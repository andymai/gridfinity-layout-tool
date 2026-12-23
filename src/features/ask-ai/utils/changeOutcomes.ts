import type { BrowserCall, CallResult, PreparedCall } from '@/agent/client/sessionTypes';
import { OPEN_COPY_SETTINGS, OPEN_EXPORT } from '@/agent/contract';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { Layout } from '@/core/types';
import { trackAskAiChange } from '@/shared/analytics/posthog/events';
import type { AskAiChangeReason } from '@/shared/analytics/posthog/events';
import { undoStepOf } from '../store/askAiDecisions';
import { CHANGE_REFUSALS, CHANGE_TOOLS, PREPARE_FAILED } from './changeRefusals';

type ChangeTool = (typeof CHANGE_TOOLS)[number];

const isChangeTool = (name: string): name is ChangeTool =>
  (CHANGE_TOOLS as readonly string[]).includes(name);

/** The change calls that wait for an answer. */
const waiting = new Map<string, { readonly tool: ChangeTool; shown: boolean }>();
/**
 * The applied changes that an Undo can still revert, each with the layout that
 * its step restores. The decision rows drop theirs long before the history does.
 */
const applied = new Map<string, { readonly tool: ChangeTool; readonly step?: Layout }>();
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
  // One request waits at a time, so an older call that still waits lost its reader.
  waiting.clear();
  undoneEarly.clear();
  const byId = new Map(prepared.map((call) => [call.id, call]));
  for (const { id, name } of calls) {
    const call = byId.get(id);
    if (call === undefined || !isChangeTool(name)) continue;
    // Final already, and the reader can leave the read beside it unanswered.
    if (isRefused(call.settled)) {
      const reason = reasonOf(name, call, call.settled);
      trackAskAiChange({ tool: name, outcome: 'refused', reason });
    } else {
      waiting.set(id, { tool: name, shown: false });
    }
  }
}

/** Counts a card once, when it is on screen: a closed panel still prepares its calls. */
export function changeShown(callId: string): void {
  const call = waiting.get(callId);
  if (call === undefined || call.shown) return;
  call.shown = true;
  trackAskAiChange({ tool: call.tool, outcome: 'shown', reason: null });
}

export function callsAnswered(
  calls: readonly PreparedCall[],
  results: readonly CallResult[]
): void {
  const asked = new Map(calls.map((call) => [call.id, call]));
  for (const result of results) {
    const tool = waiting.get(result.callId)?.tool;
    const call = asked.get(result.callId);
    if (tool === undefined || call === undefined) continue;
    waiting.delete(result.callId);
    if (result.status !== 'shared') {
      trackAskAiChange({ tool, outcome: result.status, reason: null });
    } else if (isRefused(result.data)) {
      const reason = reasonOf(tool, call, result.data);
      trackAskAiChange({ tool, outcome: 'refused', reason });
    } else {
      trackAskAiChange({ tool, outcome: 'applied', reason: null });
      // These open a window, which no Undo takes back.
      if (tool === OPEN_EXPORT || tool === OPEN_COPY_SETTINGS) continue;
      applied.set(result.callId, { tool, step: undoStepOf(result.callId) });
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
  trackAskAiChange({ tool: change.tool, outcome: 'undone', reason: null });
}

// A layout change can go back through the row's Undo, the toolbar or the keyboard.
useHistoryStore.subscribe((now, before) => {
  const reverted =
    now.past.length === before.past.length - 1 && now.future.length === before.future.length + 1
      ? before.past.at(-1)?.layout
      : undefined;
  if (reverted !== undefined) {
    for (const [callId, { step }] of applied) if (step === reverted) changeUndone(callId);
    for (const callId of waiting.keys()) if (undoStepOf(callId) === reverted) changeUndone(callId);
  }
  // Each kept step holds a whole layout, so it goes when the history lets go of it.
  for (const [callId, { step }] of applied) {
    if (step !== undefined && !now.past.some((entry) => entry.layout === step)) {
      applied.delete(callId);
    }
  }
});
