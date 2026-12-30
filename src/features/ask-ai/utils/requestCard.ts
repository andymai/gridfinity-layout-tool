import { isDecided } from '@/agent/client/exchange';
import type { PreparedCall, ReaderRequest, RequestAnswer } from '@/agent/client/session';
import { useAskAiDecisions } from '@/features/ask-ai/store/askAiDecisions';
import type { Decision } from '@/features/ask-ai/store/askAiDecisions';
import { isAppearanceCall } from './appearanceCalls';
import type { AskAiMode } from './askAiMode';
import type { ChangeCallData } from './browserCalls';
import { cardToolOf } from './cardKinds';
import { isCopySettingsCall } from './copySettingsCalls';
import { isDeleteCall } from './deleteCalls';
import { isDesignCall } from './designCalls';
import type { DesignCallData } from './designCalls';
import { isExportCall } from './exportCalls';
import { isManageCall } from './manageCalls';
import { isRenameCall } from './renameCalls';
import { isReportCall, reportData } from './reportCalls';

export const layoutOf = (call: PreparedCall): string | null =>
  (call.data as ChangeCallData | null)?.layoutId ?? null;

function changeState(changes: readonly PreparedCall[]): 'none' | 'ok' | 'blocked' {
  if (changes.length === 0) return 'none';
  return changes.every((call) => call.unavailable) ? 'blocked' : 'ok';
}

export interface CardParts {
  readonly reads: readonly PreparedCall[];
  readonly changes: readonly PreparedCall[];
  /** The card asks the reader to share data. */
  readonly readable: boolean;
  readonly change: 'none' | 'ok' | 'blocked';
  readonly changeTool: AskAiMode | 'any' | null;
  readonly inTool: boolean;
  /** Apply can work in the tool on screen. */
  readonly applicable: boolean;
  /** A new design can also go into the open design, as the card's second Apply. */
  readonly intoOpen: boolean;
}

/** What a request asks of the reader, with the tool on screen and the open layout. */
export function cardParts(
  calls: ReaderRequest['calls'],
  toolMode: AskAiMode | null,
  activeLayoutId: string | null
): CardParts {
  // A read that the app answered at once, such as the trace of a sent photo, is not the reader's to allow.
  const reads = calls.filter((call) => call.kind !== 'change' && !isDecided(call));
  // A change that the app answered at once goes back with the reads; the reader decides nothing.
  const changes = calls.filter((call) => call.kind === 'change' && !isDecided(call));
  const changeTool = changes[0] ? cardToolOf(changes[0]) : null;
  const inTool = changeTool === 'any' || changeTool === toolMode;
  return {
    reads,
    changes,
    readable: reads.some((call) => !call.unavailable),
    change: changeState(changes),
    changeTool,
    inTool,
    // A design change checks its design again at Apply, which refuses it for another design.
    applicable:
      inTool &&
      changes.some(
        (call) =>
          !call.unavailable &&
          (isDesignCall(call) ||
            isExportCall(call) ||
            isCopySettingsCall(call) ||
            isAppearanceCall(call) ||
            isRenameCall(call) ||
            isManageCall(call) ||
            isReportCall(call) ||
            isDeleteCall(call) ||
            layoutOf(call) === activeLayoutId)
      ),
    intoOpen: changes.some(
      (call) =>
        !call.unavailable &&
        isDesignCall(call) &&
        (call.data as DesignCallData | null)?.into !== undefined
    ),
  };
}

export const declinedDecision = (call: PreparedCall): Decision => ({
  outcome: 'declined',
  summary: reportData(call)?.text ?? call.title,
  ...(isExportCall(call) || isCopySettingsCall(call) ? { tool: 'export' as const } : {}),
  ...(isReportCall(call) ? { tool: 'report' as const } : {}),
});

/** The answer of a press on the card, or on the bar over its preview. A no leaves its row at once. */
export function changesAnswer(
  { changes, readable }: CardParts,
  sharesReads: boolean,
  apply: boolean | 'alternative'
): RequestAnswer {
  if (!apply) {
    const { record } = useAskAiDecisions.getState();
    for (const call of changes) {
      if (!call.unavailable) record(call.id, declinedDecision(call));
    }
  }
  return { ...(readable ? { reads: sharesReads } : {}), changes: apply };
}
