import type { BrowserCall, CallResult, PreparedCall } from '@/agent/client/sessionTypes';
import { OPEN_COPY_SETTINGS, OPEN_EXPORT, SEND_REPORT } from '@/agent/contract';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { trackAskAiChange } from '@/shared/analytics/posthog/events';
import type { AskAiChangeReason } from '@/shared/analytics/posthog/events';
import { undoStepOf } from '../store/askAiDecisions';
import type { ChangeEffort } from './effort';
import { isPrepareFailure } from '@/agent/contract/prepareFailure';
import { CHANGE_REFUSALS, isChangeTool } from './changeRefusals';
import type { ChangeTool } from './changeRefusals';

/** The change calls that wait for an answer. */
interface Waiting {
  readonly tool: ChangeTool;
  shown: boolean;
  readonly hasOutcome: boolean;
  /** The reader passed its card, then reviewed it again. */
  readonly again?: true;
  readonly effort: ChangeEffort;
}
const waiting = new Map<string, Waiting>();
const seen = new Set<string>();
/**
 * The applied changes that an Undo can still revert, each with its undo step.
 * The decision rows drop theirs long before the history does.
 */
const applied = new Map<
  string,
  { readonly tool: ChangeTool; readonly step?: number; readonly effort: ChangeEffort }
>();
// A design's Apply answers only after its build, and its row offers Undo before that.
const undoneEarly = new Set<string>();

const isRefused = (data: unknown): data is { readonly outcome: 'refused'; reason?: unknown } =>
  typeof data === 'object' && data !== null && 'outcome' in data && data.outcome === 'refused';

const isUnconfirmed = (data: unknown): boolean =>
  typeof data === 'object' && data !== null && 'outcome' in data && data.outcome === 'unconfirmed';

// The refusal's text can hold names from the layout, so only a code leaves the browser.
function reasonOf(tool: ChangeTool, call: PreparedCall, data: unknown): AskAiChangeReason {
  if (call.settled === undefined) {
    return isRefused(data) && 'tried' in data ? 'app_error' : 'stale';
  }
  const [mixed, several] = CHANGE_REFUSALS[tool];
  if (call.settled === mixed) return 'mixed';
  if (call.settled === several) return 'several';
  return isRefused(data) && isPrepareFailure(data.reason) ? 'app_error' : 'rejected';
}

export function callsPrepared(
  calls: readonly BrowserCall[],
  prepared: readonly PreparedCall[],
  effort: ChangeEffort = {}
): void {
  // One request waits at a time, so an older call that still waits lost its reader.
  waiting.clear();
  undoneEarly.clear();
  const byId = new Map(prepared.map((call) => [call.id, call]));
  for (const { id, name } of calls) {
    const call = byId.get(id);
    if (call === undefined || !isChangeTool(name)) continue;
    const again = seen.has(id) ? { again: true as const } : {};
    seen.add(id);
    const hasOutcome = isRefused(call.settled);
    if (hasOutcome) {
      const reason = reasonOf(name, call, call.settled);
      trackAskAiChange({ tool: name, outcome: 'refused', reason, ...again, ...effort });
    }
    if (!hasOutcome || call.unavailable) {
      waiting.set(id, { tool: name, shown: false, hasOutcome, ...again, effort });
    }
  }
}

const factsOf = ({ again, effort }: Waiting): { again?: true } & ChangeEffort => ({
  ...(again ? { again } : {}),
  ...effort,
});

/** Counts a card once, when it is on screen: a closed panel still prepares its calls. */
export function changeShown(callId: string): void {
  const call = waiting.get(callId);
  if (call === undefined || call.shown) return;
  call.shown = true;
  trackAskAiChange({ tool: call.tool, outcome: 'shown', reason: null, ...factsOf(call) });
}

export function callsAnswered(
  calls: readonly PreparedCall[],
  results: readonly CallResult[]
): void {
  const asked = new Map(calls.map((call) => [call.id, call]));
  for (const result of results) {
    const waited = waiting.get(result.callId);
    const call = asked.get(result.callId);
    if (waited === undefined || call === undefined) continue;
    const { tool } = waited;
    const facts = factsOf(waited);
    waiting.delete(result.callId);
    if (waited.hasOutcome) continue;
    if (result.status !== 'shared') {
      trackAskAiChange({ tool, outcome: result.status, reason: null, ...facts });
    } else if (isRefused(result.data)) {
      const reason = reasonOf(tool, call, result.data);
      trackAskAiChange({ tool, outcome: 'refused', reason, ...facts });
    } else if (isUnconfirmed(result.data)) {
      trackAskAiChange({ tool, outcome: 'refused', reason: 'app_error', ...facts });
    } else {
      trackAskAiChange({ tool, outcome: 'applied', reason: null, ...facts });
      // No Undo takes back an opened window or a sent report.
      if (tool === OPEN_EXPORT || tool === OPEN_COPY_SETTINGS || tool === SEND_REPORT) continue;
      applied.set(result.callId, {
        tool,
        step: undoStepOf(result.callId),
        effort: waited.effort,
      });
    }
    if (undoneEarly.delete(result.callId)) changeUndone(result.callId);
  }
}

export function changeUndone(callId: string): void {
  if (waiting.has(callId)) {
    undoneEarly.add(callId);
    return;
  }
  const change = applied.get(callId);
  if (change === undefined) return;
  applied.delete(callId);
  trackAskAiChange({ tool: change.tool, outcome: 'undone', reason: null, ...change.effort });
}

// A layout change can go back through the row's Undo, the toolbar or the keyboard.
useHistoryStore.subscribe((now, before) => {
  const reverted =
    now.past.length === before.past.length - 1 && now.future.length === before.future.length + 1
      ? before.past.at(-1)?.step
      : undefined;
  if (reverted !== undefined) {
    for (const [callId, { step }] of applied) if (step === reverted) changeUndone(callId);
    for (const callId of waiting.keys()) if (undoStepOf(callId) === reverted) changeUndone(callId);
  }
  for (const [callId, { step }] of applied) {
    if (step !== undefined && !now.past.some((entry) => entry.step === step)) {
      applied.delete(callId);
    }
  }
});
