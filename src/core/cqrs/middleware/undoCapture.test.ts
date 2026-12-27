import { describe, it, expect, beforeEach } from 'vitest';
import { ok, err } from '@/core/result';
import { layoutInvalidOperation } from '@/core/result/constructors';
import { useLayoutStore } from '@/core/store/layout';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { binId, gridUnits } from '@/core/types';
import type { Layout } from '@/core/types';
import {
  resetLayoutStore,
  resetHistoryStore,
  createTestBin,
  createTestLayout,
} from '@/test/testUtils';
import {
  undoCaptureMiddleware,
  batch,
  batchFrom,
  captureUndoStart,
  currentUndoStep,
  joinUndoStep,
  _resetUndoCaptureState,
} from './undoCapture';
import type { Command } from '../commands';
import type { DomainEvent } from '../events';
import type { NextFn } from '../types';

/** Create a minimal command for testing */
function createTestCommand(
  overrides: Partial<{ source: Command['meta']['source'] }> = {}
): Command {
  return {
    type: 'bin.add',
    payload: {
      layerId: 'layer1',
      x: 0,
      y: 0,
      width: 1,
      depth: 1,
      height: 3,
      category: 'cat1',
    },
    meta: {
      id: 'cmd_test_1',
      timestamp: Date.now(),
      correlationId: 'cor_test_1',
      source: overrides.source ?? 'user',
    },
  } as unknown as Command;
}

/** A next function that succeeds and changes the layout, as a handler's event does */
function successNext(): NextFn<Command, DomainEvent> {
  return () => {
    useLayoutStore.setState(({ layout }) => ({ layout: { ...layout, name: `${layout.name}+` } }));
    return ok({ value: undefined, events: [] });
  };
}

/** A next function that succeeds and changes nothing, as a fill with no room left does */
function unchangedNext(): NextFn<Command, DomainEvent> {
  return () => ok({ value: undefined, events: [] });
}

/** Create a next function that returns an error */
function failureNext(): NextFn<Command, DomainEvent> {
  return () => err(layoutInvalidOperation('bin.add', 'test failure'));
}

describe('undoCaptureMiddleware', () => {
  beforeEach(() => {
    resetLayoutStore();
    resetHistoryStore();
    _resetUndoCaptureState();
  });

  it('pushes undo entry on successful command', () => {
    const layout = createTestLayout({ name: 'Before mutation' });
    useLayoutStore.setState({ layout });

    const command = createTestCommand();
    const result = undoCaptureMiddleware(command, successNext());

    expect(result.ok).toBe(true);

    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(1);
    expect(history.past[0].layout.name).toBe('Before mutation');
    expect(history.canUndo).toBe(true);
  });

  it('keeps the history and the redo steps when a command changes nothing', () => {
    const undone = { layout: createTestLayout(), commandType: 'unknown' as const };
    useHistoryStore.setState({ future: [undone], canRedo: true });

    const result = undoCaptureMiddleware(createTestCommand(), unchangedNext());

    expect(result.ok).toBe(true);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(useHistoryStore.getState().future).toEqual([undone]);
  });

  it('keeps the history when a command replaces the layout with an equal one', () => {
    useLayoutStore.setState({ layout: createTestLayout() });
    const replaceNext: NextFn<Command, DomainEvent> = () => {
      useLayoutStore.setState({ layout: structuredClone(useLayoutStore.getState().layout) });
      return ok({ value: undefined, events: [] });
    };

    undoCaptureMiddleware(createTestCommand(), replaceNext);
    batch(() => undoCaptureMiddleware(createTestCommand(), replaceNext));

    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it('does not push undo entry on failed command', () => {
    const layout = createTestLayout();
    useLayoutStore.setState({ layout });

    const command = createTestCommand();
    const result = undoCaptureMiddleware(command, failureNext());

    expect(result.ok).toBe(false);

    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(0);
    expect(history.canUndo).toBe(false);
  });

  it('skips undo capture for replay commands', () => {
    const layout = createTestLayout();
    useLayoutStore.setState({ layout });

    const command = createTestCommand({ source: 'replay' });
    const result = undoCaptureMiddleware(command, successNext());

    expect(result.ok).toBe(true);

    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(0);
  });

  it('skips undo capture for collab commands (remote Liveblocks mutations)', () => {
    const layout = createTestLayout();
    useLayoutStore.setState({ layout });

    const command = createTestCommand({ source: 'collab' });
    const result = undoCaptureMiddleware(command, successNext());

    expect(result.ok).toBe(true);

    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(0);
  });

  it('collab command outside any batch does not push its own undo entry', () => {
    // Without the `source === 'collab'` skip, a remote mutation dispatched
    // through the command bus outside a batch would gain its own undo slot
    // — so a local user's next undo would silently revert a remote peer's
    // edit the user never made. With the skip, collab commands pass through
    // without contributing to the local history stack.
    //
    // NOTE: this does NOT prevent a collab command dispatched DURING a
    // local `batch()` from being reverted when the user undoes the batch
    // — the batch snapshot captures pre-batch state. Full batch isolation
    // of remote commands is a separate, bigger change. Today remote
    // mutations bypass the command bus via useLayoutStore.importLayout,
    // so the batch scenario is latent rather than live.
    const layout = createTestLayout({ name: 'Original' });
    useLayoutStore.setState({ layout });

    const mutatingNext: NextFn<Command, DomainEvent> = () => {
      useLayoutStore.setState({
        layout: { ...useLayoutStore.getState().layout, name: 'Remote change' },
      });
      return ok({ value: undefined, events: [] });
    };

    const result = undoCaptureMiddleware(createTestCommand({ source: 'collab' }), mutatingNext);

    expect(result.ok).toBe(true);
    // Store was mutated by the command pipeline…
    expect(useLayoutStore.getState().layout.name).toBe('Remote change');
    // …but the collab command did NOT produce a local undo entry.
    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it('batch() groups multiple dispatches into one undo snapshot', () => {
    const layout = createTestLayout({ name: 'Original' });
    useLayoutStore.setState({ layout });

    // successNext that mutates state so batch detects the change
    const mutatingNext: NextFn<Command, DomainEvent> = () => {
      useLayoutStore.setState({
        layout: { ...useLayoutStore.getState().layout, name: 'Changed' },
      });
      return ok({ value: undefined, events: [] });
    };

    batch(() => {
      undoCaptureMiddleware(createTestCommand(), mutatingNext);
      undoCaptureMiddleware(createTestCommand(), mutatingNext);
    });

    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(1);
    expect(history.past[0].layout.name).toBe('Original');
  });

  it('does not name a batch after a command that replaced the layout with an equal one', () => {
    const equalNext: NextFn<Command, DomainEvent> = () => {
      const copy = structuredClone(useLayoutStore.getState().layout);
      useLayoutStore.setState({ layout: copy });
      return ok({ value: undefined, events: [] });
    };
    const first = { ...createTestCommand(), type: 'drawer.setOutline' } as Command;

    batch(() => {
      undoCaptureMiddleware(first, equalNext);
      undoCaptureMiddleware(createTestCommand(), successNext());
    });

    const { past } = useHistoryStore.getState();
    expect(past).toHaveLength(1);
    expect(past[0]).toMatchObject({ commandType: 'bin.add' });
    expect(past[0]?.commandCount).toBeUndefined();
  });

  it('resets re-entrancy guard after command completes', () => {
    const layout = createTestLayout({ name: 'First' });
    useLayoutStore.setState({ layout });

    // First command
    undoCaptureMiddleware(createTestCommand(), successNext());

    // Update layout for second command
    const layout2 = createTestLayout({ name: 'Second' });
    useLayoutStore.setState({ layout: layout2 });

    // Second command should also capture (guard was released)
    undoCaptureMiddleware(createTestCommand(), successNext());

    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(2);
    expect(history.past[0].layout.name).toBe('First');
    expect(history.past[1].layout.name).toBe('Second');
  });

  it('resets re-entrancy guard even when command throws', () => {
    const layout = createTestLayout();
    useLayoutStore.setState({ layout });

    const throwingNext: NextFn<Command, DomainEvent> = () => {
      throw new Error('Handler exploded');
    };

    expect(() => undoCaptureMiddleware(createTestCommand(), throwingNext)).toThrow(
      'Handler exploded'
    );

    // Guard should be reset — next call should work normally
    const layout2 = createTestLayout({ name: 'After error' });
    useLayoutStore.setState({ layout: layout2 });

    const result = undoCaptureMiddleware(createTestCommand(), successNext());
    expect(result.ok).toBe(true);

    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(1);
    expect(history.past[0].layout.name).toBe('After error');
  });

  it('batch() pushes undo snapshot when callback throws after partial mutations', () => {
    const layout = createTestLayout({ name: 'Original' });
    useLayoutStore.setState({ layout });

    const mutatingNext: NextFn<Command, DomainEvent> = () => {
      useLayoutStore.setState({
        layout: { ...useLayoutStore.getState().layout, name: 'Mutated' },
      });
      return ok({ value: undefined, events: [] });
    };

    // Run a batch where a mutation succeeds and then the callback throws
    expect(() => {
      batch(() => {
        undoCaptureMiddleware(createTestCommand(), mutatingNext);
        throw new Error('mid-batch failure');
      });
    }).toThrow('mid-batch failure');

    // Despite the throw, the pre-batch snapshot must have been pushed
    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(1);
    expect(history.past[0].layout.name).toBe('Original');
  });

  it('batch() does not push undo snapshot when callback throws without any mutations', () => {
    const layout = createTestLayout({ name: 'Original' });
    useLayoutStore.setState({ layout });

    expect(() => {
      batch(() => {
        throw new Error('immediate failure');
      });
    }).toThrow('immediate failure');

    // No mutations occurred, so no undo entry should be recorded
    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(0);
  });

  it('snapshots layout before handler mutates it', () => {
    const layout = createTestLayout({ name: 'Before' });
    useLayoutStore.setState({ layout });

    // next() mutates the store, simulating what a real handler does
    const mutatingNext: NextFn<Command, DomainEvent> = () => {
      useLayoutStore.setState({ layout: createTestLayout({ name: 'After' }) });
      return ok({ value: undefined, events: [] });
    };

    undoCaptureMiddleware(createTestCommand(), mutatingNext);

    const history = useHistoryStore.getState();
    expect(history.past).toHaveLength(1);
    // The snapshot should be the state BEFORE the handler ran
    expect(history.past[0].layout.name).toBe('Before');
  });
});

describe('batchFrom', () => {
  beforeEach(() => {
    resetLayoutStore();
    resetHistoryStore();
    _resetUndoCaptureState();
  });

  function renameNext(name: string): NextFn<Command, DomainEvent> {
    return () => {
      useLayoutStore.setState({ layout: { ...useLayoutStore.getState().layout, name } });
      return ok({ value: undefined, events: [] });
    };
  }

  it('records one step back to the captured start, past the live writes after it', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Before drag' }) });
    const start = captureUndoStart();
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Frame 1' }) });
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Frame 2' }) });

    batchFrom(start, () => undoCaptureMiddleware(createTestCommand(), renameNext('Final')));

    const { past } = useHistoryStore.getState();
    expect(past).toHaveLength(1);
    expect(past[0]?.layout.name).toBe('Before drag');
    expect(useLayoutStore.getState().layout.name).toBe('Final');
  });

  it('keeps the start apart from later writes to the live layout', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Before drag' }) });
    const start = captureUndoStart();
    useLayoutStore.getState().layout.layers.length = 0;

    expect(start.layout.layers.length).toBeGreaterThan(0);
  });

  it('records the step when the final dispatch sends what the last live write showed', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Before drag' }) });
    const start = captureUndoStart();
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Final' }) });

    batchFrom(start, () => undoCaptureMiddleware(createTestCommand(), renameNext('Final')));

    expect(useHistoryStore.getState().past.map((step) => step.layout.name)).toEqual([
      'Before drag',
    ]);
  });

  it('records the step when the final dispatch leaves the live layout untouched', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Before drag' }) });
    const start = captureUndoStart();
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Final' }) });

    batchFrom(start, () => undoCaptureMiddleware(createTestCommand(), unchangedNext()));

    const { past } = useHistoryStore.getState();
    expect(past.map((step) => [step.layout.name, step.commandType])).toEqual([
      ['Before drag', 'bin.add'],
    ]);
  });

  it('records nothing when the final dispatch fails', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Before drag' }) });
    const start = captureUndoStart();

    batchFrom(start, () => undoCaptureMiddleware(createTestCommand(), failureNext()));

    expect(useHistoryStore.getState().past).toHaveLength(0);
  });

  it('records the step when the final dispatch fails and the live edit stays', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Before drag' }) });
    const start = captureUndoStart();
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Frame 1' }) });

    batchFrom(start, () => undoCaptureMiddleware(createTestCommand(), failureNext()));

    expect(useHistoryStore.getState().past.map((step) => step.layout.name)).toEqual([
      'Before drag',
    ]);
  });

  it('defers to an enclosing batch, which owns the snapshot', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Outer start' }) });
    const outerFirst = renameNext('Middle');

    batch(() => {
      undoCaptureMiddleware(createTestCommand(), outerFirst);
      const start = captureUndoStart();
      batchFrom(start, () => undoCaptureMiddleware(createTestCommand(), renameNext('Final')));
    });

    const { past } = useHistoryStore.getState();
    expect(past).toHaveLength(1);
    expect(past[0]?.layout.name).toBe('Outer start');
  });
});

describe('joinUndoStep', () => {
  beforeEach(() => {
    resetLayoutStore();
    resetHistoryStore();
    _resetUndoCaptureState();
  });

  it('adds no step, so one undo takes back the edit and what completed it', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Start' }) });
    undoCaptureMiddleware(createTestCommand(), successNext());

    joinUndoStep(currentUndoStep(), () =>
      undoCaptureMiddleware(createTestCommand(), successNext())
    );

    expect(useLayoutStore.getState().layout.name).toBe('Start++');
    expect(useHistoryStore.getState().past.map((step) => step.layout.name)).toEqual(['Start']);
  });

  it('is a step of its own when there is none to join', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Start' }) });

    joinUndoStep(undefined, () => undoCaptureMiddleware(createTestCommand(), successNext()));

    expect(useLayoutStore.getState().layout.name).toBe('Start+');
    expect(useHistoryStore.getState().past.map((step) => step.layout.name)).toEqual(['Start']);
  });

  it('is a step of its own when the history lost its step', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Start' }) });
    undoCaptureMiddleware(createTestCommand(), successNext());
    const step = currentUndoStep();
    useHistoryStore.getState().clear();

    joinUndoStep(step, () => undoCaptureMiddleware(createTestCommand(), successNext()));
    expect(useHistoryStore.getState().past.map((entry) => entry.layout.name)).toEqual(['Start+']);
  });

  it('keeps redo, and records the next edit again after an error', () => {
    useHistoryStore.setState({
      future: [{ layout: createTestLayout(), commandType: 'bin.add' }],
      canRedo: true,
    });
    expect(() =>
      joinUndoStep(currentUndoStep(), () => {
        throw new Error('stop');
      })
    ).toThrow('stop');
    expect(useHistoryStore.getState().canRedo).toBe(true);

    undoCaptureMiddleware(createTestCommand(), successNext());
    expect(useHistoryStore.getState().past).toHaveLength(1);
  });

  it('leaves the snapshot of an enclosing batch alone', () => {
    useLayoutStore.setState({ layout: createTestLayout({ name: 'Start' }) });
    batch(() => {
      joinUndoStep(currentUndoStep(), () =>
        undoCaptureMiddleware(createTestCommand(), successNext())
      );
      undoCaptureMiddleware(createTestCommand(), successNext());
    });
    expect(useHistoryStore.getState().past.map((step) => step.layout.name)).toEqual(['Start']);
  });

  const withBins = (...widths: number[]) =>
    createTestLayout({
      bins: widths.map((width, i) =>
        createTestBin({ id: binId(`bin-${i}`), width: gridUnits(width) })
      ),
    });
  const setWidth =
    (id: string, width: number): NextFn<Command, DomainEvent> =>
    () => {
      const { layout } = useLayoutStore.getState();
      const bins = layout.bins.map((b) => (b.id === id ? { ...b, width: gridUnits(width) } : b));
      useLayoutStore.setState({ layout: { ...layout, bins } });
      return ok({ value: undefined, events: [] });
    };
  const widthsOf = (entries: readonly { layout: Layout }[]) =>
    entries.map((entry) => entry.layout.bins.map((b) => b.width));

  it('completes the edits made since its step, but not a field that they set', () => {
    useLayoutStore.setState({ layout: withBins(2, 2, 2) });
    undoCaptureMiddleware(createTestCommand(), setWidth('bin-0', 3));
    const step = currentUndoStep();
    undoCaptureMiddleware(createTestCommand(), setWidth('bin-2', 5));

    joinUndoStep(step, () => {
      undoCaptureMiddleware(createTestCommand(), setWidth('bin-1', 3));
    });

    expect(widthsOf(useHistoryStore.getState().past)).toEqual([
      [2, 2, 2],
      [3, 3, 2],
    ]);
  });

  it('completes the redo of its step when that was undone', () => {
    useLayoutStore.setState({ layout: withBins(2, 2) });
    undoCaptureMiddleware(createTestCommand(), setWidth('bin-0', 3));
    const step = currentUndoStep() ?? 0;
    useHistoryStore.setState((state) => ({
      past: [{ layout: withBins(2, 2), step: step + 1, commandType: 'bin.add' }],
      future: [{ ...state.past[0], layout: useLayoutStore.getState().layout }],
    }));

    joinUndoStep(step, () => {
      undoCaptureMiddleware(createTestCommand(), setWidth('bin-1', 3));
    });

    expect(widthsOf(useHistoryStore.getState().future)).toEqual([[3, 3]]);
    expect(widthsOf(useHistoryStore.getState().past)).toEqual([[2, 2]]);
  });

  it('completes a later step that is back on the value that the layout has now', () => {
    useLayoutStore.setState({ layout: withBins(2, 2) });
    undoCaptureMiddleware(createTestCommand(), setWidth('bin-0', 3));
    const step = currentUndoStep();
    undoCaptureMiddleware(createTestCommand(), setWidth('bin-1', 5));
    undoCaptureMiddleware(createTestCommand(), setWidth('bin-1', 2));
    undoCaptureMiddleware(createTestCommand(), setWidth('bin-0', 6));

    joinUndoStep(step, () => {
      undoCaptureMiddleware(createTestCommand(), setWidth('bin-1', 4));
    });

    expect(widthsOf(useHistoryStore.getState().past)).toEqual([
      [2, 2],
      [3, 4],
      [3, 5],
      [3, 4],
    ]);
  });

  it('keeps a redo that sets the value from before its step again', () => {
    useLayoutStore.setState({ layout: withBins(2, 2) });
    const step = 1;
    useHistoryStore.setState({
      past: [],
      future: [withBins(5, 2), withBins(5, 3), withBins(2, 3)].map((layout, i) => ({
        layout,
        step: step + i,
        commandType: 'bin.update',
      })),
    });

    joinUndoStep(step, () => {
      undoCaptureMiddleware(createTestCommand(), setWidth('bin-0', 4));
      undoCaptureMiddleware(createTestCommand(), setWidth('bin-1', 4));
    });

    expect(widthsOf(useHistoryStore.getState().future)).toEqual([
      [5, 4],
      [5, 3],
      [2, 3],
    ]);
  });
});
