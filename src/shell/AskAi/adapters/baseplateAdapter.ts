import { addedFindings } from '@/agent/changes/findingDiff';
import { CHECK_LIMITS, OPEN_EXPORT } from '@/agent/contract';
import type { CheckFinding, MemberedFinding } from '@/agent/contract';
import type { StarterId } from '@/agent/contract/askFacts';
import { effectiveGridUnitMmY, mm } from '@/core/types';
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
import { hasEffectivePerimeter } from '@/features/baseplate/utils/buildFullParams';
import { lowProfileConnectorsFit } from '@/features/baseplate/utils/lowProfileFit';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import {
  selectedPart,
  setBaseplatePreview,
  useBaseplatePageStore,
} from '@/features/baseplate/store/baseplatePageStore';
import { plateParts } from '@/features/baseplate/utils/plateParts';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';
import { plateWarnings, stackPrintActive } from '@/features/baseplate/utils/plateWarnings';
import type { BaseplateScreen, SelectedPlatePart } from '@/agent/contract/baseplateScreen';
import type { AskedPart } from '@/shared/askAi/askAiEntry';
import {
  baseplateOnScreen,
  baseplateScreenOf,
  plateWarningFinding,
  selectedPlatePartOf,
} from '@/shell/AskAi/adapters/baseplateScreen';
import { followStores, subjectOf } from './situationSource';

// A plate within this much of the drawer fits; the panel rounds to tenths too.
const FIT_SLACK_MM = 0.05;

type StoredBaseplateParams = NonNullable<Layout['baseplateParams']>;

/**
 * The baseplate page's checks, on the layout's own settings even while a
 * preview shows others, or on `params`, `gridShift` and `lowProfileBase` when
 * given: pieces past the print bed, a plate past the measured drawer, and the
 * panel's warnings.
 */
export function checkBaseplate(
  params?: StoredBaseplateParams,
  gridShift?: BaseplatePlate['gridShift'],
  lowProfileBase?: boolean
): CheckFinding[] {
  return checkBaseplateMembers(params, gridShift, lowProfileBase).map((one) => one.finding);
}

/** {@link checkBaseplate} with the label of each piece past the print bed. */
export function checkBaseplateMembers(
  params?: StoredBaseplateParams,
  gridShift?: BaseplatePlate['gridShift'],
  lowProfileBase?: boolean
): MemberedFinding[] {
  const findings: MemberedFinding[] = [];
  const { activeLayoutId, layout: live } = useLayoutStore.getState();
  if (!isRealLayoutId(activeLayoutId)) return findings;
  const layout: Layout = {
    ...live,
    lowProfileBase: (lowProfileBase ?? live.lowProfileBase === true) ? true : undefined,
    baseplateParams: params ?? live.baseplateParams,
    drawer:
      gridShift === undefined
        ? live.drawer
        : { ...live.drawer, gridShiftX: mm(gridShift.x), gridShiftY: mm(gridShift.y) },
  };
  const stored = layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
  const { nozzleSizeMm, maxPrintHeightMm } = useSettingsStore.getState().settings.printSettings;
  const input = layoutGenerationInput(layout, stored, nozzleSizeMm);
  const tiling = computeBaseplateTiling(input.params, input.bedWidthMm, input.bedDepthMm);
  const over = tiling.bedOverages;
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
  const warnings = plateWarnings({
    layout,
    stored,
    tiling,
    nozzleSizeMm,
    maxPrintHeightMm,
    format: useBaseplatePageStore.getState().exportFileNameConfig.format,
  });
  for (const warning of warnings)
    findings.push({ finding: plateWarningFinding(warning), members: [] });
  return findings;
}

function partOnPlate(key: string | null): SelectedPlatePart | undefined {
  if (key === null) return undefined;
  const { layout } = useLayoutStore.getState();
  const { params, bedWidthMm, bedDepthMm } = layoutGenerationInput(
    layout,
    layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
    useSettingsStore.getState().settings.printSettings.nozzleSizeMm
  );
  const { isSplit, pieces } = computeBaseplateTiling(params, bedWidthMm, bedDepthMm);
  const part = plateParts(params, isSplit ? pieces : []).find((one) => one.key === key);
  return part && selectedPlatePartOf(part);
}

// The hint runs as each question goes, so a check that throws gives no screen and never stops the question.
function baseplateScreen(askedAt?: AskedPart): BaseplateScreen | null {
  if (!isRealLayoutId(useLayoutStore.getState().activeLayoutId)) return null;
  try {
    const page = useBaseplatePageStore.getState();
    const selected = partOnPlate(askedAt ? askedAt.key : selectedPart(page));
    return {
      ...baseplateScreenOf(page, checkBaseplate().slice(0, CHECK_LIMITS.FINDINGS)),
      ...(selected && { selected }),
    };
  } catch {
    return null;
  }
}

function baseplateFits(id: StarterId): boolean {
  const plate = useLayoutStore.getState().layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
  // A vertical stack prints with no magnet holes, and as an eco plate only with mixed sizes.
  const { format } = useBaseplatePageStore.getState().exportFileNameConfig;
  const stacks = stackPrintActive(plate, format);
  if (id === 'magnets') return !plate.magnetHoles && !stacks;
  if (id === 'joinPieces') return plate.connectorNubs !== true;
  if (id !== 'eco') return true;
  return plate.ecoPlate !== true && (!stacks || plate.stackPrint?.mixedSizes === true);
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
    subscribe: followStores(useLayoutStore, useBaseplatePageStore, useSettingsStore),
    get: baseplateSituation,
    subject: subjectOf(() => {
      const { nozzleSizeMm, maxPrintHeightMm } = useSettingsStore.getState().settings.printSettings;
      const { format } = useBaseplatePageStore.getState().exportFileNameConfig;
      return [useLayoutStore.getState().layout, nozzleSizeMm, maxPrintHeightMm, format];
    }),
    fits: baseplateFits,
  },
  openDesign: () => null,
  baseplateScreen,
  onScreen: () => baseplateOnScreen(baseplateScreen()),
  prepareChange: async (call) =>
    call.name === OPEN_EXPORT
      ? (await import('./baseplateExportCall')).prepareBaseplateExportCall(call)
      : null,
  applyChange: async (call, _mutations, signal) =>
    (await import('./baseplateExportCall')).applyBaseplateExportCall(call, signal),
  preview: (call) => {
    if (!isBaseplateCall(call)) return;
    // On the settings as they are now, and only on the card's own layout, as Apply runs it.
    const prepared = currentBaseplateChange(call);
    if (prepared?.kind === 'preview') {
      setBaseplatePreview(
        prepared.shown ?? prepared.params,
        prepared.shift ?? null,
        prepared.lowProfileBase ?? null,
        prepared.drawer !== undefined
      );
    }
  },
  clearPreview: () => setBaseplatePreview(null),
  checkChange: (after, before) => {
    const found = checkBaseplateMembers(after.params, after.gridShift, after.lowProfileBase);
    const added = new Set(
      addedFindings(
        checkBaseplateMembers(before.params, before.gridShift, before.lowProfileBase),
        found
      )
    );
    return {
      findings: found
        .slice(0, CHECK_LIMITS.FINDINGS)
        .map((one) => ({ ...one.finding, added: added.has(one) })),
    };
  },
  plateShaped: (layout) =>
    hasEffectivePerimeter(
      layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS,
      layout.drawer.width,
      layout.drawer.depth,
      layout.gridUnitMm,
      layout.drawer.outline,
      effectiveGridUnitMmY(layout)
    ),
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
