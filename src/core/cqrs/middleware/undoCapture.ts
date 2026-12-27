/**
 * Undo Capture Middleware + Batch Transactions
 *
 * Snapshots layout state before command execution for undo/redo.
 * Always included in the middleware pipeline.
 *
 * Batch mode: `batch(() => { ... })` groups multiple dispatches under
 * a single undo snapshot. The middleware skips per-command snapshots
 * when a batch is active — the batch function handles the snapshot.
 */

import { useLayoutStore } from '@/core/store/layout';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import {
  useHistoryStore,
  captureSelectionSnapshot,
  isInHistory,
  newUndoStep,
} from '@/core/cqrs/undo/historyStore';
import type { Bin, Layout } from '@/core/types';
import { isOk } from '@/core/result';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { isSameValue } from '@/shared/utils/isSameValue';
import type { Command, CommandType, SelectionSnapshot } from '../commands';
import type { DomainEvent } from '../events';
import type { CommandResult, NextFn } from '../types';
import { getMiddlewareFlags } from './middlewareConfig';

/** When true, a batch is active — middleware skips individual snapshots */
let isBatching = false;

let batchStep: number | undefined;
/** The first command type that succeeded during a batch, which names its undo entry */
let batchCommandType: CommandType | null = null;
let batchCommandCount = 0;
let batchMixed = false;
let batchHalfGridMode = false;
/** The edit was already on screen when the batch began, so its commands confirm it without a change */
let batchHasLiveEdit = false;

function recordBatchCommand(type: CommandType): void {
  if (batchCommandType === null) {
    batchCommandType = type;
    batchCommandCount = 1;
  } else if (type === batchCommandType) {
    batchCommandCount += 1;
  } else {
    batchMixed = true;
  }
}

function pushBatchEntry(snapshot: Layout, selectionSnapshot: SelectionSnapshot): void {
  const counted = !batchMixed && batchCommandCount > 1;
  const modeChanged = useHalfGridModeStore.getState().halfGridMode !== batchHalfGridMode;
  useHistoryStore.getState().push(snapshot, batchCommandType ?? 'unknown', selectionSnapshot, {
    ...(batchStep === undefined ? {} : { step: batchStep }),
    ...(counted ? { commandCount: batchCommandCount } : {}),
    ...(modeChanged ? { halfGridMode: batchHalfGridMode } : {}),
  });
  mlTracking.recordAction();
}

function resetBatchState(): void {
  isBatching = false;
  batchStep = undefined;
  batchCommandType = null;
  batchCommandCount = 0;
  batchMixed = false;
  batchHalfGridMode = false;
  batchHasLiveEdit = false;
}

/** Compared by value, because a command can replace an object with an equal one. */
function hasChangedSince(before: Layout): boolean {
  return !isSameValue(before, useLayoutStore.getState().layout);
}

export function undoCaptureMiddleware(
  command: Command,
  next: NextFn<Command, DomainEvent>
): CommandResult<unknown, DomainEvent> {
  // Skip undo capture for commands that don't need it (library, designer, UI, restore)
  const flags = getMiddlewareFlags(command.type);
  if (!flags.undo) {
    return next(command);
  }

  // Skip undo capture for replayed, cascaded, and collab commands.
  //
  // `collab` was added here because `CommandSource` already reserves it for
  // remote Liveblocks mutations. Today remote mutations bypass the command
  // bus entirely (useCollabSync applies them via useLayoutStore.importLayout),
  // so this is defense-in-depth for the day collab commands flow through
  // the pipeline — without the skip they would pick up their own undo
  // entry, and a local undo would revert a remote peer's edit.
  //
  // NOTE: if a collab command is dispatched *during* a local `batch()`, the
  // skip here only prevents a per-command entry. The batch itself still
  // captures a pre-batch snapshot, so the undo-the-batch path would ALSO
  // revert any mutations that landed during the batch, including a collab
  // one. Full batch isolation of remote commands needs a separate change
  // (e.g. re-snapshot mid-batch on remote mutation); the safe interim
  // behavior is that collab mutations bypass this path entirely.
  if (
    command.meta.source === 'replay' ||
    command.meta.source === 'cascade' ||
    command.meta.source === 'collab'
  ) {
    return next(command);
  }

  // Skip if inside a batch — batch() handles the snapshot
  if (isBatching) {
    // A command can succeed without a change (a height already at its
    // limit), and that one must not count toward or name the batch.
    const before = useLayoutStore.getState().layout;
    const batched = next(command);
    if (isOk(batched) && (batchHasLiveEdit || hasChangedSince(before))) {
      recordBatchCommand(command.type);
    }
    return batched;
  }

  // Clone BEFORE next() — Immer produces a new state object on mutation,
  // so the pre-mutation reference stays immutable, but we need a deep copy
  // for the undo stack (the snapshot must survive future mutations).
  // Selection is captured at the same moment so undo restores the user's
  // activeLayerId/activeCategoryId/focus rather than silently resetting to
  // `layers[0]` via post-hoc pruning.
  const layout = useLayoutStore.getState().layout;
  const snapshot = structuredClone(layout);
  const selectionSnapshot = captureSelectionSnapshot();

  const result = next(command);

  // A command can succeed without a change (a fill with no room left). A step
  // for it would undo nothing and drop the redo history.
  if (isOk(result) && hasChangedSince(layout)) {
    useHistoryStore.getState().push(snapshot, command.type, selectionSnapshot);
    mlTracking.recordAction();
  }

  return result;
}

/**
 * Execute multiple mutations under a single undo snapshot.
 *
 * Captures one layout snapshot before the callback runs. All commands
 * dispatched inside the callback skip individual undo capture. If the
 * layout changes during the batch, the snapshot is pushed to the
 * history stack.
 *
 * Only accepts synchronous callbacks — async callbacks would escape the
 * batch scope when `isBatching` is cleared in the `finally` block.
 *
 * Supports nesting — inner batch() calls are no-ops (the outermost
 * batch owns the snapshot).
 *
 * A half-grid mode change inside the callback joins the entry, so undo and
 * redo set the mode back with the layout.
 *
 * @returns The return value of the callback.
 *
 * @example
 * ```ts
 * batch(() => {
 *   deleteBin(id1);
 *   deleteBin(id2);
 * });
 * // One undo step reverts both deletions
 * ```
 */
export function batch<T>(fn: () => T): T {
  // Nested batch — just run, outer batch owns the snapshot
  if (isBatching) {
    return fn();
  }
  return runBatch(captureUndoStart(), fn);
}

/** The undo step of the edit that runs now, or of the newest one. */
export function currentUndoStep(): number | undefined {
  return isBatching ? batchStep : useHistoryStore.getState().past.at(-1)?.step;
}

/** Makes in a layout from after a step the changes of bins that the step now has too. */
function lateChanges(before: Layout, after: Layout): (layout: Layout, isUndone: boolean) => Layout {
  const old = new Map(before.bins.map((bin) => [bin.id, bin]));
  const changes = new Map(
    after.bins.flatMap((now) => {
      const was = old.get(now.id);
      return was === undefined || was === now ? [] : [[now.id, { was, now }] as const];
    })
  );
  // Redo goes on from the layout of now, so a value that comes back after another was set again.
  const setByRedo = new Set<string>();
  return (layout, isUndone) => {
    if (!layout.bins.some((bin) => changes.has(bin.id))) return layout;
    const bins = layout.bins.map((bin): Bin => {
      const change = changes.get(bin.id);
      if (!change) return bin;
      const { was, now } = change;
      const next = { ...bin };
      const keys = new Set([...Object.keys(was), ...Object.keys(now)]) as Set<keyof Bin>;
      for (const key of keys) {
        if (isSameValue(was[key], now[key])) continue;
        const field = `${bin.id}:${key}`;
        // A later step that set the same field keeps its own value.
        if (!isSameValue(bin[key], was[key])) {
          if (isUndone) setByRedo.add(field);
        } else if (!setByRedo.has(field)) {
          Object.assign(next, { [key]: now[key] });
        }
      }
      return next;
    });
    return { ...layout, bins };
  };
}

/**
 * Runs commands that complete an undo step, such as an effect of an edit that
 * had to wait for storage. They add no step, so one undo takes back the edit and
 * them. An edit made during the wait keeps them when it is undone. With no step to
 * complete, or one that the history lost, they are one of their own.
 */
export function joinUndoStep<T>(step: number | undefined, fn: () => T): T {
  if (isBatching) return fn();
  if (step === undefined || !isInHistory(step)) return batch(fn);
  resetBatchState();
  isBatching = true;
  batchStep = step;
  const { layout: before } = useLayoutStore.getState();
  try {
    return fn();
  } finally {
    const { layout: after } = useLayoutStore.getState();
    if (before !== after) {
      useHistoryStore.getState().amendAfter(step, lateChanges(before, after));
    }
    resetBatchState();
  }
}

/** The state an edit started from, held until the edit becomes one undo step. */
export interface UndoStart {
  readonly layout: Layout;
  readonly selection: SelectionSnapshot;
}

export function captureUndoStart(): UndoStart {
  return {
    layout: structuredClone(useLayoutStore.getState().layout),
    selection: captureSelectionSnapshot(),
  };
}

/**
 * `batch()` for an edit that wrote the layout live before its final dispatch,
 * such as a slider drag that previews each frame through the store. The undo
 * step restores `start`, taken before the first live write, rather than the
 * state just before `fn`.
 */
export function batchFrom<T>(start: UndoStart, fn: () => T): T {
  if (isBatching) {
    return fn();
  }
  return runBatch(start, fn);
}

function runBatch<T>(
  { layout: snapshot, selection: selectionSnapshot }: UndoStart,
  fn: () => T
): T {
  resetBatchState();
  isBatching = true;
  batchStep = newUndoStep();
  batchHalfGridMode = useHalfGridModeStore.getState().halfGridMode;
  batchHasLiveEdit = hasChangedSince(snapshot);
  try {
    return fn();
  } finally {
    // Also after an error or a refused command: what stays in the layout can be undone.
    if (hasChangedSince(snapshot)) pushBatchEntry(snapshot, selectionSnapshot);
    resetBatchState();
  }
}

/**
 * Reset batch state.
 * Exported for testing only — not part of the public API.
 */
export function _resetUndoCaptureState(): void {
  resetBatchState();
}
