import { addedFindings } from '@/agent/changes/findingDiff';
import { CHECK_LIMITS } from '@/agent/contract';
import type { CheckFinding, MemberedFinding } from '@/agent/contract';
import { mm } from '@/core/types';
import type { Layout } from '@/core/types';
import { summarizeBaseplate } from '@/agent/reader/designs';
import { isRealLayoutId } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useSettingsStore } from '@/core/store/settings';
import { CheckUnavailable } from '@/features/ask-ai/adapter';
import type { AskAiAdapter, AskAiSituation, BaseplatePlate } from '@/features/ask-ai/adapter';
import {
  currentBaseplateChange,
  isBaseplateCall,
  registerLowProfileRule,
} from '@/features/ask-ai/utils/baseplateCalls';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { lowProfileConnectorsFit } from '@/features/baseplate/utils/lowProfileFit';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import {
  setBaseplatePreview,
  useBaseplatePageStore,
} from '@/features/baseplate/store/baseplatePageStore';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';

// A plate within this much of the drawer fits; the panel rounds to tenths too.
const FIT_SLACK_MM = 0.05;

type StoredBaseplateParams = NonNullable<Layout['baseplateParams']>;

/**
 * The baseplate page's checks, on the layout's own settings even while a
 * preview shows others, or on `params` and `gridShift` when given: pieces past
 * the print bed, and a plate past the measured drawer.
 */
export function checkBaseplate(
  params?: StoredBaseplateParams,
  gridShift?: BaseplatePlate['gridShift']
): CheckFinding[] {
  return checkBaseplateMembers(params, gridShift).map((one) => one.finding);
}

/** {@link checkBaseplate} with the label of each piece past the print bed. */
export function checkBaseplateMembers(
  params?: StoredBaseplateParams,
  gridShift?: BaseplatePlate['gridShift']
): MemberedFinding[] {
  const findings: MemberedFinding[] = [];
  const { activeLayoutId, layout: live } = useLayoutStore.getState();
  if (!isRealLayoutId(activeLayoutId)) return findings;
  const layout: Layout = {
    ...live,
    baseplateParams: params ?? live.baseplateParams,
    drawer:
      gridShift === undefined
        ? live.drawer
        : { ...live.drawer, gridShiftX: mm(gridShift.x), gridShiftY: mm(gridShift.y) },
  };
  const input = layoutGenerationInput(
    layout,
    layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
    useSettingsStore.getState().settings.printSettings.nozzleSizeMm
  );
  const over = computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm).bedOverages;
  if (over.length > 0) {
    findings.push({
      finding: {
        code: 'pieceOverBed',
        severity: 'problem',
        count: over.length,
        names: over.slice(0, 5).map((piece) => piece.label.slice(0, 48)),
      },
      members: over.map((piece) => ({ id: piece.label })),
    });
  }
  const measured = layout.drawer.measuredMm;
  if (measured) {
    const plate = summarizeBaseplate(layout).plateMm;
    const overMm = Math.max(plate.width - measured.width, plate.depth - measured.depth);
    if (overMm > FIT_SLACK_MM) {
      findings.push({
        finding: { code: 'plateOverDrawer', severity: 'problem', mm: Math.round(overMm * 10) / 10 },
        members: [],
      });
    }
  }
  return findings;
}

function baseplateSituation(): AskAiSituation {
  if (!isRealLayoutId(useLayoutStore.getState().activeLayoutId)) return 'other';
  const { wasmStatus, generation, tiling } = useBaseplatePageStore.getState();
  // An engine that did not load fails each plate, so no setting of this plate is the cause.
  const engineDown = wasmStatus === 'unsupported' || wasmStatus === 'error';
  if (generation.status === 'error' && !engineDown) return 'failed';
  return tiling?.isSplit ? 'split' : 'default';
}

export const baseplateAdapter: AskAiAdapter = {
  place: () => 'app/baseplate',
  situation: {
    subscribe: (listener) => {
      const stops = [useLayoutStore.subscribe(listener), useBaseplatePageStore.subscribe(listener)];
      return () => stops.forEach((stop) => stop());
    },
    get: baseplateSituation,
  },
  openDesign: () => null,
  preview: (call) => {
    if (!isBaseplateCall(call)) return;
    // On the settings as they are now, and only on the card's own layout, as Apply runs it.
    const prepared = currentBaseplateChange(call);
    if (prepared?.kind === 'preview') {
      setBaseplatePreview(prepared.params, prepared.shift ?? null, prepared.lowProfileBase ?? null);
    }
  },
  clearPreview: () => setBaseplatePreview(null),
  checkChange: (after, before) => {
    const found = checkBaseplateMembers(after.params, after.gridShift);
    const added = new Set(
      addedFindings(checkBaseplateMembers(before.params, before.gridShift), found)
    );
    return {
      findings: found
        .slice(0, CHECK_LIMITS.FINDINGS)
        .map((one) => ({ ...one.finding, added: added.has(one) })),
    };
  },
  check: () => {
    const { activeLayoutId } = useLayoutStore.getState();
    if (!isRealLayoutId(activeLayoutId)) return Promise.reject(new CheckUnavailable());
    return Promise.resolve(checkBaseplate());
  },
};

const lowProfileFits = (layout: Layout, params: StoredBaseplateParams): boolean =>
  lowProfileConnectorsFit(
    layout,
    params,
    useSettingsStore.getState().settings.printSettings.nozzleSizeMm
  );

registerLowProfileRule(lowProfileFits);
