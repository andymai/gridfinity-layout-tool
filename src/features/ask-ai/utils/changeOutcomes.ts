import type { BrowserCall, CallResult, PreparedCall } from '@/agent/client/sessionTypes';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { trackAskAiChange } from '@/shared/analytics/posthog/events';
import type { AskAiChangeReason } from '@/shared/analytics/posthog/events';
import { undoStepOf } from '../store/askAiDecisions';
import { CHANGE_REFUSALS, CHANGE_TOOLS, PREPARE_FAILED } from './changeRefusals';

type ChangeTool = (typeof CHANGE_TOOLS)[number];

const isChangeTool = (name: string): name is ChangeTool =>
  (CHANGE_TOOLS as readonly string[]).includes(name);

/** The change calls that wait for an answer. */
const waiting = new Map<string, ChangeTool>();
/** The applied changes that an Undo can still revert. */
const applied = new Map<string, { readonly tool: ChangeTool; readonly traceId: string | null }>();
// A design's Apply answers only after its build, and its row offers Undo before that.
const undoneEarly = new Set<string>();

const isRefused = (data: unknown): data is { readonly outcome: 'refused'; reason?: unknown } =>
  typeof data === 'object' && data !== null && 'outcome' in data && data.outcome === 'refused';

// The refusal's text can hold names from the layout, so only a code leaves the browser.
function reasonOf(tool: ChangeTool, call: PreparedCall, data: unknown): AskAiChangeReason {
  if (call.settled === undefined) return 'stale';
  const [mixed, several] = CHANGE_REFUSALS[tool];
  if (call.settled === mixed) return 'mixed';
  if (call.settled === several) return 'several';
  return isRefused(data) && data.reason === PREPARE_FAILED ? 'app_error' : 'rejected';
}

export function callsPrepared(
  calls: readonly BrowserCall[],
  prepared: readonly PreparedCall[]
): void {
  const byId = new Map(prepared.map((call) => [call.id, call]));
  for (const { id, name } of calls) {
    const call = byId.get(id);
    if (call === undefined || !isChangeTool(name)) continue;
    waiting.set(id, name);
    if (call.settled === undefined && !call.unavailable) {
      trackAskAiChange({ tool: name, outcome: 'shown', reason: null, traceId: null });
    }
  }
}

export function callsAnswered(
  calls: readonly PreparedCall[],
  results: readonly CallResult[],
  traceId: string | null
): void {
  const asked = new Map(calls.map((call) => [call.id, call]));
  for (const result of results) {
    const tool = waiting.get(result.callId);
    const call = asked.get(result.callId);
    if (tool === undefined || call === undefined) continue;
    waiting.delete(result.callId);
    if (result.status !== 'shared') {
      trackAskAiChange({ tool, outcome: result.status, reason: null, traceId });
    } else if (isRefused(result.data)) {
      const reason = reasonOf(tool, call, result.data);
      trackAskAiChange({ tool, outcome: 'refused', reason, traceId });
    } else {
      trackAskAiChange({ tool, outcome: 'applied', reason: null, traceId });
      applied.set(result.callId, { tool, traceId });
    }
    if (undoneEarly.delete(result.callId)) changeUndone(result.callId);
  }
}

/** Counts the first Undo of a change. */
export function changeUndone(callId: string): void {
  if (waiting.has(callId)) {
    undoneEarly.add(callId);
    return;
  }
  const change = applied.get(callId);
  if (change === undefined) return;
  applied.delete(callId);
  trackAskAiChange({ ...change, outcome: 'undone', reason: null });
}

// A layout change can go back through the row's Undo, the toolbar or the keyboard.
useHistoryStore.subscribe((now, before) => {
  const reverted =
    now.past.length === before.past.length - 1 && now.future.length === before.future.length + 1
      ? before.past.at(-1)?.layout
      : undefined;
  if (reverted === undefined) return;
  for (const callId of [...applied.keys(), ...waiting.keys()]) {
    if (undoStepOf(callId) === reverted) changeUndone(callId);
  }
});
