import { create } from 'zustand';
import type { Layout } from '@/core/types';
import type { CommandType, RestoreLayoutCommand, SelectionSnapshot } from '@/core/cqrs/commands';
import { createCommand } from '@/core/cqrs/commands';
import type { CommandBus } from '@/core/cqrs/bus/commandBus';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useToastStore } from '@/core/store/toast';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { CONSTRAINTS } from '@/core/constants';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { getCommandDescriptionKey } from '@/core/cqrs/commandDescriptions';
import { getStaticTranslation } from '@/i18n';

export function captureSelectionSnapshot(): SelectionSnapshot {
  const s = useSelectionStore.getState();
  return {
    activeLayerId: s.activeLayerId,
    activeCategoryId: s.activeCategoryId,
    selectedBinIds: [...s.selectedBinIds],
    focusedBinId: s.focusedBinId,
    quickLabelBinId: s.quickLabelBinId,
  };
}

function describeEntry(commandType: CommandType | 'unknown', commandCount = 1): string {
  return getStaticTranslation(getCommandDescriptionKey(commandType, commandCount), {
    count: commandCount,
  });
}

export interface HistoryEntry {
  layout: Layout;
  /** Names the step on either stack, so what an edit did outside the layout can follow its undo and redo. */
  step?: number;
  commandType: CommandType | 'unknown';
  /** How many `commandType` commands in a batch changed the layout. A mixed batch counts as one. */
  commandCount?: number;
  /** Selection captured at the same moment as `layout`. */
  selection?: SelectionSnapshot;
  /**
   * Half-grid mode to restore with `layout`. Set only when the entry's own
   * action changed the mode: the mode is a preference outside the layout,
   * so other entries must leave it as the user last set it.
   */
  halfGridMode?: boolean;
}

export type HistoryEntryDetails = Partial<
  Pick<HistoryEntry, 'step' | 'commandCount' | 'halfGridMode'>
>;

let lastStep = 0;

/** For a batch, which has its step before it has an entry. */
export const newUndoStep = (): number => ++lastStep;

/** The steps that the limit took from the start of this history. */
const trimmed = new Set<number>();

/**
 * Whether the history holds the step or the limit trimmed it, so all that is held
 * comes after it. False for a step that an edit after its undo dropped, or that
 * belongs to a layout that is not open any more.
 */
export function isInHistory(step: number): boolean {
  const { past, future } = useHistoryStore.getState();
  return trimmed.has(step) || [...past, ...future].some((entry) => entry.step === step);
}

function entryForCurrentState(entry: HistoryEntry): HistoryEntry {
  return {
    ...entry,
    layout: useLayoutStore.getState().layout,
    selection: captureSelectionSnapshot(),
    ...(entry.halfGridMode === undefined
      ? {}
      : { halfGridMode: useHalfGridModeStore.getState().halfGridMode }),
  };
}

let restoreBus: Pick<CommandBus, 'dispatch'> | null = null;

export function connectHistory(bus: Pick<CommandBus, 'dispatch'>): void {
  restoreBus = bus;
}

/** Taken before the stacks move, so a failure leaves them as they were. */
function restorer(): (payload: RestoreLayoutCommand['payload']) => void {
  const bus = restoreBus;
  if (!bus) throw new Error('Undo ran before the command bus loaded');
  return (payload) => {
    bus.dispatch(createCommand('layout.restore', payload));
  };
}

/** The stacks as they were, read from the store before the steps to take back. */
export type HistoryMark = Pick<HistoryState, 'past' | 'future'>;

interface HistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];

  canUndo: boolean;
  canRedo: boolean;

  push: (
    layout: Layout,
    commandType?: CommandType | 'unknown',
    selection?: SelectionSnapshot,
    details?: HistoryEntryDetails
  ) => void;
  undo: () => void;
  redo: () => void;
  /**
   * Takes back the steps made since `mark`, as if they never ran. Unlike
   * undo, it adds no Redo entry, brings back the Redo that they cleared, and
   * shows no toast. The caller reports the failure.
   */
  rollBack: (mark: HistoryMark) => void;
  /**
   * Changes the layouts that the history holds from after `step`, for an effect
   * of that step that came late. A step that the limit trimmed is before them all.
   * A step to redo that `isComplete` is left as it is, and so are the ones after it.
   */
  amendAfter: (
    step: number,
    amend: (layout: Layout) => Layout,
    isComplete?: (step: number) => boolean
  ) => void;
  /** The same for each layout that undo can go back to, for an undo that could not be kept. */
  amendPast: (amend: (layout: Layout) => Layout) => void;
  clear: () => void;
}

function amendEntry(entry: HistoryEntry, amend: (layout: Layout) => Layout): HistoryEntry {
  const layout = amend(entry.layout);
  return layout === entry.layout ? entry : { ...entry, layout };
}

/**
 * History store — undo/redo stack (max 100 states).
 *
 * Snapshots are pushed by `undoCaptureMiddleware`. `undo()` / `redo()`
 * dispatch a `layout.restore` command via the command bus, which routes
 * through `handleRestoreLayout` to apply the layout + selection state.
 * The bus path means the restore is observable by analytics middleware
 * and replayable through the event store, while undoCapture's
 * `restore` middleware profile keeps it from being captured itself.
 *
 * Lives under `cqrs/undo/` (not `core/store/`) because undo is a CQRS
 * concern. The bus imports this store through its middleware, so the store
 * gets the bus from {@link connectHistory} and does not import it.
 */
export const useHistoryStore = create<HistoryState>((set, get) => ({
  past: [],
  future: [],
  canUndo: false,
  canRedo: false,

  push: (layout, commandType = 'unknown', selection, details) => {
    set((state) => {
      const entry: HistoryEntry = {
        layout,
        step: newUndoStep(),
        commandType,
        selection,
        ...details,
      };
      const newPast = [...state.past, entry];
      if (newPast.length > CONSTRAINTS.UNDO_LIMIT) {
        const step = newPast.shift()?.step;
        if (step !== undefined) trimmed.add(step);
      }
      return {
        past: newPast,
        future: [], // Clear future on new action
        canUndo: true,
        canRedo: false,
      };
    });
  },

  undo: () => {
    const { past } = get();
    if (past.length === 0) return;
    const restore = restorer();

    const previousEntry = past[past.length - 1];
    const reverse = entryForCurrentState(previousEntry);
    const current = reverse.layout;
    const { layout: previous, commandType, commandCount } = previousEntry;

    set((state) => ({
      past: state.past.slice(0, -1),
      future: [reverse, ...state.future],
      canUndo: state.past.length > 1,
      canRedo: true,
    }));

    restore({
      layout: previous,
      direction: 'undo',
      step: previousEntry.step,
      selection: previousEntry.selection,
      halfGridMode: previousEntry.halfGridMode,
    });

    // Show undo toast with action description
    useToastStore.getState().addToast({
      message: getStaticTranslation('undo.undid', {
        action: describeEntry(commandType, commandCount),
      }),
      type: 'info',
      duration: 2000,
    });

    // Track undo for ML telemetry
    // previousLayout = state we're reverting TO, currentLayout = state we had BEFORE undo
    mlTracking.trackUndoOp(previous, current);
  },

  redo: () => {
    const { future } = get();
    if (future.length === 0) return;
    const restore = restorer();

    const nextEntry = future[0];
    const { layout: next, commandType, commandCount } = nextEntry;

    set((state) => ({
      past: [...state.past, entryForCurrentState(nextEntry)],
      future: state.future.slice(1),
      canUndo: true,
      canRedo: state.future.length > 1,
    }));

    restore({
      layout: next,
      direction: 'redo',
      step: nextEntry.step,
      selection: nextEntry.selection,
      halfGridMode: nextEntry.halfGridMode,
    });

    // Show redo toast with action description
    useToastStore.getState().addToast({
      message: getStaticTranslation('undo.redid', {
        action: describeEntry(commandType, commandCount),
      }),
      type: 'info',
      duration: 2000,
    });
  },

  rollBack: ({ past, future }) => {
    const steps = get().past.filter((entry) => !past.includes(entry));
    if (steps.length === 0) return;
    const [first] = steps;
    const restore = restorer();
    set({ past, future, canUndo: past.length > 0, canRedo: future.length > 0 });
    restore({
      layout: first.layout,
      direction: 'undo',
      selection: first.selection,
      // Only a step that changed the mode has it.
      halfGridMode: steps.find((step) => step.halfGridMode !== undefined)?.halfGridMode,
    });
  },

  amendAfter: (step, amend, isComplete = () => false) => {
    if (!isInHistory(step)) return;
    const { past, future } = get();
    const done = past.findIndex((entry) => entry.step === step);
    const undone = future.findIndex((entry) => entry.step === step);
    const complete = future.findIndex(
      (entry, i) => i >= undone && entry.step !== undefined && isComplete(entry.step)
    );
    const end = complete < 0 ? future.length : complete;
    // An entry of the past holds the layout from before its step, and one of the future from after it.
    set({
      past: past.map((entry, i) => (i > done && undone < 0 ? amendEntry(entry, amend) : entry)),
      future: future.map((entry, i) => (i >= undone && i < end ? amendEntry(entry, amend) : entry)),
    });
  },

  amendPast: (amend) =>
    set(({ past }) => ({ past: past.map((entry) => amendEntry(entry, amend)) })),

  clear: () => {
    trimmed.clear();
    set({ past: [], future: [], canUndo: false, canRedo: false });
  },
}));
