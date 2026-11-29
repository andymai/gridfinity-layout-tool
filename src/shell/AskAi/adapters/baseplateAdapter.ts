import type { CheckFinding } from '@/agent/contract';
import { summarizeBaseplate } from '@/agent/reader/designs';
import { isRealLayoutId } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import { isBaseplateCall } from '@/features/ask-ai/utils/baseplateCalls';
import type { BaseplateCallData } from '@/features/ask-ai/utils/baseplateCalls';
import {
  setBaseplatePreview,
  useBaseplatePageStore,
} from '@/features/baseplate/store/baseplatePageStore';

// A plate within this much of the drawer fits; the panel rounds to tenths too.
const FIT_SLACK_MM = 0.05;

/** The baseplate page's checks: pieces past the print bed, and a plate past the measured drawer. */
export function checkBaseplate(): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const over = useBaseplatePageStore.getState().tiling?.bedOverages ?? [];
  if (over.length > 0) {
    findings.push({
      code: 'pieceOverBed',
      severity: 'problem',
      count: over.length,
      names: over.slice(0, 5).map((piece) => piece.label.slice(0, 48)),
    });
  }
  const { activeLayoutId, layout } = useLayoutStore.getState();
  const measured = layout.drawer.measuredMm;
  if (isRealLayoutId(activeLayoutId) && measured) {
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

export const baseplateAdapter: AskAiAdapter = {
  place: () => 'app/baseplate',
  openDesign: () => null,
  preview: (call) => {
    const params = isBaseplateCall(call) ? (call.data as BaseplateCallData).params : null;
    if (params !== null) setBaseplatePreview(params);
  },
  clearPreview: () => setBaseplatePreview(null),
  check: () => Promise.resolve(checkBaseplate()),
};
