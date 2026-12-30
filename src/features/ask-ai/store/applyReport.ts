import { create } from 'zustand';
import type { PreparedCall } from '@/agent/client/session';
import type { AppliedBuild } from '@/agent/contract/designScreen';
import type { TFunction } from '@/i18n';
import { CARD_KINDS, cardKindOf } from '../utils/cardKinds';

/** What became of an Apply, for a reader who cannot see the row that it leaves in the chat. */
export interface ApplyReport {
  readonly callId: string;
  readonly message: string;
  readonly type: 'success' | 'error';
  /** The change is in place, and an Undo can take it back. */
  readonly undoes: boolean;
}

export const useApplyReport = create<{ readonly report: ApplyReport | null }>()(() => ({
  report: null,
}));

/** The fields that the results of a design and a baseplate change share. */
interface ApplyResult {
  readonly outcome?: string;
  readonly created?: boolean;
  readonly build?: AppliedBuild;
  readonly made?: readonly unknown[];
  readonly added?: number;
  readonly changed?: number;
  readonly removed?: number;
}

/** A pack of pockets that already sit well only names the smaller bin, and leaves no undo step. */
const wroteNothing = ({ added, changed, removed }: ApplyResult): boolean =>
  added === 0 && changed === 0 && removed === 0;

function told(result: ApplyResult | null, t: TFunction): Omit<ApplyReport, 'callId'> {
  if (result?.outcome !== 'applied') {
    const partly = (result?.made?.length ?? 0) > 0;
    const message = t(partly ? 'askAi.passed.saved' : 'askAi.passed.failed');
    return { message, type: 'error', undoes: false };
  }
  const undoes = result.created !== true && !wroteNothing(result);
  if (result.build?.state === 'failed') {
    const reason = result.build.failure?.message ?? '';
    return { message: t('askAi.change.buildFailed', { reason }), type: 'error', undoes };
  }
  const message = t(
    result.created === true ? 'binDesigner.newDesignCreated' : 'askAi.decision.applied'
  );
  return { message, type: 'success', undoes };
}

/** Keeps the result of an Apply in a 3D tool. A null result is an Apply that threw. */
export function reportApply(call: PreparedCall, result: unknown, t: TFunction): void {
  const { preview } = CARD_KINDS[cardKindOf(call)];
  if (preview !== 'designer' && preview !== 'baseplate') return;
  useApplyReport.setState({
    report: { callId: call.id, ...told(result as ApplyResult | null, t) },
  });
}
