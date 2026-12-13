import type { CheckFinding } from '@/agent/contract';
import { summarizeBaseplate } from '@/agent/reader/designs';
import { isRealLayoutId } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { CheckUnavailable } from '@/features/ask-ai/adapter';
import type { AskAiAdapter, AskAiSituation } from '@/features/ask-ai/adapter';
import { currentBaseplateChange, isBaseplateCall } from '@/features/ask-ai/utils/baseplateCalls';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { storedGenerationInput } from '@/features/baseplate/hooks/storedGenerationInput';
import {
  setBaseplatePreview,
  useBaseplatePageStore,
} from '@/features/baseplate/store/baseplatePageStore';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';

// A plate within this much of the drawer fits; the panel rounds to tenths too.
const FIT_SLACK_MM = 0.05;

/**
 * The baseplate page's checks, on the layout's own settings even while a
 * preview shows others: pieces past the print bed, and a plate past the
 * measured drawer.
 */
export function checkBaseplate(): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const { activeLayoutId, layout } = useLayoutStore.getState();
  if (!isRealLayoutId(activeLayoutId)) return findings;
  const live = storedGenerationInput(layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS);
  const over = computeBaseplateTiling(live.params, live.bedWidthMm, live.bedDepthMm).bedOverages;
  if (over.length > 0) {
    findings.push({
      code: 'pieceOverBed',
      severity: 'problem',
      count: over.length,
      names: over.slice(0, 5).map((piece) => piece.label.slice(0, 48)),
    });
  }
  const measured = layout.drawer.measuredMm;
  if (measured) {
    const plate = summarizeBaseplate(layout).plateMm;
    const overMm = Math.max(plate.width - measured.width, plate.depth - measured.depth);
    if (overMm > FIT_SLACK_MM) {
      findings.push({
        code: 'plateOverDrawer',
        severity: 'problem',
        mm: Math.round(overMm * 10) / 10,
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
    if (prepared?.kind === 'preview') setBaseplatePreview(prepared.params, prepared.shift ?? null);
  },
  clearPreview: () => setBaseplatePreview(null),
  check: () => {
    const { activeLayoutId } = useLayoutStore.getState();
    if (!isRealLayoutId(activeLayoutId)) return Promise.reject(new CheckUnavailable());
    return Promise.resolve(checkBaseplate());
  },
};
