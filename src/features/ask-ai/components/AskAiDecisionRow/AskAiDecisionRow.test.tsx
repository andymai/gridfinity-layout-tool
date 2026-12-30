import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import * as changeOutcomes from '../../utils/changeOutcomes';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { CONSTRAINTS } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { registerChangeOwner, registerDesignOnScreen } from '../../adapter';
import { undoStepOf, useAskAiDecisions } from '../../store/askAiDecisions';
import { AskAiDecisionRow } from './AskAiDecisionRow';

const collab = vi.hoisted(() => ({ isCollaborative: false }));
vi.mock('@/shared/hooks/useCollabMode', () => ({
  useCollabMode: () => ({ isCollaborative: collab.isCollaborative, canEdit: true, shareId: null }),
}));

const layout = createTestLayout({ name: 'Before' });
const applied = {
  outcome: 'applied' as const,
  summary: 'Add five spice bins along the front',
  grid: { width: 4, depth: 3 },
  bins: [
    { label: 'Cumin', x: 0, y: 0, width: 1, depth: 1, layer: 1, color: '#2dd4bf', changed: true },
  ],
};

const design = vi.hoisted(() => ({
  onTop: true,
  undone: null as boolean | null,
  undo: vi.fn(),
  openId: 'open' as string | null,
}));
const designListeners = new Set<() => void>();
const moveDesign = (undone: boolean | null, onTop = !undone): void =>
  act(() => {
    Object.assign(design, { undone, onTop });
    for (const listener of designListeners) listener();
  });

const undoButton = (): HTMLElement | null => screen.queryByRole('button', { name: 'Undo' });

function expectUndone(summary: string): void {
  expect(screen.getByRole('region', { name: 'Undone' })).toHaveTextContent(summary);
  expect(screen.getByText('Undone')).toHaveClass('text-content-tertiary');
  expect(screen.getByText('Undone').querySelector('svg')).toBeNull();
  expect(undoButton()).not.toBeInTheDocument();
}

function expectApplied(): void {
  expect(screen.getByRole('region', { name: 'Applied' })).toBeInTheDocument();
  expect(screen.getByText('Applied')).toHaveClass('text-success');
  expect(screen.getByText('Applied').querySelector('svg')).not.toBeNull();
}

beforeEach(() => {
  design.onTop = true;
  design.undone = null;
  design.openId = 'open';
  design.undo.mockClear();
  collab.isCollaborative = false;
  resetAllStores();
  sessionStorage.clear();
  useAskAiDecisions.setState({ decisions: {} });
  useHistoryStore.getState().clear();
});

describe('AskAiDecisionRow', () => {
  it('offers Undo only while the applied set is the last undo step', () => {
    useLayoutStore.setState({ layout: { ...layout, name: 'After' } });
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    useAskAiDecisions.getState().record('toolu_a', applied, useHistoryStore.getState().past.at(-1));
    render(<AskAiDecisionRow callId="toolu_a" />);
    expect(screen.getByText('Applied')).toBeInTheDocument();
    expect(screen.getByText('Add five spice bins along the front')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'The layout after the changes' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(useLayoutStore.getState().layout.name).toBe('Before');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('offers the Undo of a delete in any tool and in a live room, and names what stayed', () => {
    collab.isCollaborative = true;
    const undo = vi.fn(() => true);
    registerChangeOwner('delete', {
      subscribe: () => () => undefined,
      build: () => null,
      buildError: () => null,
      canUndo: () => true,
      undo,
    });
    useAskAiDecisions.getState().record('toolu_d', {
      outcome: 'applied',
      summary: 'Deleted 1 of 2 items',
      unsaved: ['Vice'],
      tool: 'delete',
    });
    render(<AskAiDecisionRow callId="toolu_d" toolMode="designer" />);
    expect(screen.getByText('Not deleted: Vice')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalledWith('toolu_d');
  });

  it('hides Undo in a shared live room, where a restore can drop the others edits', () => {
    collab.isCollaborative = true;
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    useAskAiDecisions.getState().record('toolu_a', applied, useHistoryStore.getState().past.at(-1));
    render(<AskAiDecisionRow callId="toolu_a" />);
    expect(screen.getByText('Applied')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('hides Undo once a later edit is on top', () => {
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    useAskAiDecisions.getState().record('toolu_a', applied, useHistoryStore.getState().past.at(-1));
    render(<AskAiDecisionRow callId="toolu_a" />);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    act(() => useHistoryStore.getState().push({ ...layout, name: 'After' }, 'bin.update'));
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('offers Undo again after Undo and Redo, which rebuild the history entries', () => {
    useLayoutStore.setState({ layout: { ...layout, name: 'After' } });
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    useAskAiDecisions.getState().record('toolu_a', applied, useHistoryStore.getState().past.at(-1));
    render(<AskAiDecisionRow callId="toolu_a" />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    act(() => useHistoryStore.getState().redo());
    expect(useLayoutStore.getState().layout.name).toBe('After');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('keeps Undo when a late effect of an earlier edit reaches the layout that it restores', () => {
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    useAskAiDecisions.getState().record('toolu_a', applied, useHistoryStore.getState().past.at(-1));
    render(<AskAiDecisionRow callId="toolu_a" />);
    act(() => useHistoryStore.getState().amendPast((before) => ({ ...before, name: 'Late' })));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(useLayoutStore.getState().layout.name).toBe('Late');
  });

  describe('a layout change that was taken back', () => {
    const { undo, redo, push, clear } = useHistoryStore.getState();

    beforeEach(() => {
      useLayoutStore.setState({ layout: { ...layout, name: 'After' } });
      push(layout, 'layout.applyChangeSet');
      useAskAiDecisions
        .getState()
        .record('toolu_a', applied, useHistoryStore.getState().past.at(-1));
    });

    it('says Undone after an Undo, and Applied again after a Redo', () => {
      render(<AskAiDecisionRow callId="toolu_a" />);
      expectApplied();
      act(undo);
      expectUndone(applied.summary);
      act(redo);
      expectApplied();
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expectUndone(applied.summary);
    });

    it('stays Undone after a new edit, after another layout opens, and after a reload', () => {
      undo();
      push(layout, 'bin.update');
      clear();
      render(<AskAiDecisionRow callId="toolu_a" />);
      expectUndone(applied.summary);
      expect(
        JSON.parse(sessionStorage.getItem('gridfinity:ask-ai-decisions') ?? '{}')
      ).toMatchObject({ toolu_a: { outcome: 'applied', undone: true } });
    });

    it('stays Applied under later edits, also once the limit trims its step', () => {
      render(<AskAiDecisionRow callId="toolu_a" />);
      act(() => {
        for (let i = 0; i < CONSTRAINTS.UNDO_LIMIT; i++) push(layout, 'bin.update');
        undo();
      });
      expectApplied();
      expect(undoButton()).not.toBeInTheDocument();
    });
  });

  it('lets go of the undo steps of the rows that it drops', () => {
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    const step = useHistoryStore.getState().past.at(-1);
    useAskAiDecisions.getState().record('toolu_first', applied, step);
    expect(undoStepOf('toolu_first')).toBe(step?.step);
    for (let i = 0; i < 40; i++) {
      useAskAiDecisions.getState().record(`toolu_${i}`, { outcome: 'declined', summary: 'x' });
    }
    expect(useAskAiDecisions.getState().decisions).not.toHaveProperty('toolu_first');
    expect(undoStepOf('toolu_first')).toBeUndefined();
  });

  it('says that a declined set did not apply, and keeps the row after a reload', () => {
    useAskAiDecisions
      .getState()
      .record('toolu_b', { outcome: 'declined', summary: 'Stash the pliers' });
    expect(JSON.parse(sessionStorage.getItem('gridfinity:ask-ai-decisions') ?? '{}')).toMatchObject(
      {
        toolu_b: { outcome: 'declined' },
      }
    );
    render(<AskAiDecisionRow callId="toolu_b" />);
    expect(screen.getByText('Not applied')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('shows what the stored chat tells when this tab holds no decision, with no Undo and no map', () => {
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    const { rerender } = render(
      <AskAiDecisionRow callId="toolu_h" stored={{ decided: 'applied', summary: 'Spice bins' }} />
    );
    expect(screen.getByRole('region', { name: 'Applied' })).toHaveTextContent('Spice bins');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    rerender(
      <AskAiDecisionRow callId="toolu_h" stored={{ decided: 'created', summary: 'Pen tray' }} />
    );
    expect(screen.getByRole('region', { name: 'Applied' })).toHaveTextContent('Created');

    rerender(
      <AskAiDecisionRow callId="toolu_h" stored={{ decided: 'declined', summary: 'Spice bins' }} />
    );
    expect(screen.getByRole('region', { name: 'Not applied' })).toHaveTextContent('Spice bins');
  });

  it('names the old names that a rename card left, live and restored', () => {
    useAskAiDecisions.getState().record('toolu_r', {
      outcome: 'applied',
      summary: 'Renamed 1 of 3 items',
      tool: 'rename',
      unsaved: ['Vice Grips', 'Garage'],
    });
    const { unmount } = render(<AskAiDecisionRow callId="toolu_r" />);
    expect(screen.getByText('Renamed 1 of 3 items')).toBeInTheDocument();
    // Each name that stayed must be readable, so the line wraps and never cuts.
    const notRenamed = screen.getByText('Not renamed: Vice Grips and Garage');
    expect(notRenamed).toHaveClass('[overflow-wrap:anywhere]');
    expect(notRenamed).not.toHaveClass('truncate');
    unmount();
    const stored = { decided: 'applied' as const, summary: 'Garage drawer' };
    const { rerender } = render(
      <AskAiDecisionRow
        callId="toolu_s"
        stored={{ ...stored, rename: { items: 3, unsaved: ['Vice Grips', 'Garage'] } }}
      />
    );
    expect(screen.getByText('Renamed 1 of 3 items')).toBeInTheDocument();
    expect(screen.getByText('Not renamed: Vice Grips and Garage')).toBeInTheDocument();
    rerender(<AskAiDecisionRow callId="toolu_s" stored={{ ...stored, rename: { items: 3 } }} />);
    expect(screen.getByText('Rename 3 items')).toBeInTheDocument();
    expect(screen.queryByText(/Not renamed/)).not.toBeInTheDocument();
  });

  it('names an export window that opened or did not, with no Undo', () => {
    const { rerender } = render(
      <AskAiDecisionRow callId="toolu_e" stored={{ decided: 'opened', summary: 'Screw bin' }} />
    );
    expect(screen.getByRole('region', { name: 'Opened' })).toHaveTextContent('Screw bin');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();

    rerender(
      <AskAiDecisionRow callId="toolu_e" stored={{ decided: 'notOpened', summary: 'Screw bin' }} />
    );
    expect(screen.getByRole('region', { name: 'Not opened' })).toBeInTheDocument();

    useAskAiDecisions
      .getState()
      .record('toolu_x', { outcome: 'applied', summary: 'Export Screw bin', tool: 'export' });
    rerender(<AskAiDecisionRow callId="toolu_x" />);
    expect(screen.getByRole('region', { name: 'Opened' })).toHaveTextContent('Export Screw bin');
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('says whether a report went out, live and after a reload, with no Undo', () => {
    const summary = 'The export has no bins.';
    const { rerender } = render(
      <AskAiDecisionRow callId="toolu_s" stored={{ decided: 'sent', summary }} />
    );
    expect(screen.getByRole('region', { name: 'Sent' })).toHaveTextContent(summary);
    rerender(<AskAiDecisionRow callId="toolu_s" stored={{ decided: 'notSent', summary }} />);
    expect(screen.getByRole('region', { name: 'Not sent' })).toHaveTextContent(summary);

    const { record } = useAskAiDecisions.getState();
    record('toolu_r', { outcome: 'applied', summary, tool: 'report' });
    rerender(<AskAiDecisionRow callId="toolu_r" />);
    expect(screen.getByRole('region', { name: 'Sent' })).toHaveTextContent(summary);
    record('toolu_q', { outcome: 'declined', summary, tool: 'report' });
    rerender(<AskAiDecisionRow callId="toolu_q" />);
    expect(screen.getByRole('region', { name: 'Not sent' })).toHaveTextContent(summary);

    const unsure = 'May not have arrived';
    record('toolu_u', { outcome: 'declined', summary, tool: 'report', unconfirmed: true });
    rerender(<AskAiDecisionRow callId="toolu_u" />);
    expect(screen.getByRole('region', { name: unsure })).toHaveTextContent(summary);
    rerender(<AskAiDecisionRow callId="toolu_v" stored={{ decided: 'unconfirmed', summary }} />);
    expect(screen.getByRole('region', { name: unsure })).toHaveTextContent(summary);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('labels a stored export that sent no name, as a declined card does', () => {
    render(<AskAiDecisionRow callId="toolu_e" stored={{ decided: 'notOpened', summary: '' }} />);
    expect(screen.getByRole('region', { name: 'Not opened' })).toHaveTextContent('Export');
  });

  it("shows this tab's own decision in place of the stored one, with its map and Undo", () => {
    useLayoutStore.setState({ layout: { ...layout, name: 'After' } });
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    useAskAiDecisions.getState().record('toolu_a', applied, useHistoryStore.getState().past.at(-1));
    render(
      <AskAiDecisionRow callId="toolu_a" stored={{ decided: 'applied', summary: 'Stored' }} />
    );
    expect(screen.getByText('Add five spice bins along the front')).toBeInTheDocument();
    expect(screen.queryByText('Stored')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'The layout after the changes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('shows nothing for a call without a decision', () => {
    const { container } = render(<AskAiDecisionRow callId="toolu_none" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the Applied row of a design change', () => {
  registerChangeOwner('design', {
    subscribe: (listener) => {
      designListeners.add(listener);
      return () => designListeners.delete(listener);
    },
    build: () => null,
    buildError: () => null,
    canUndo: () => design.onTop,
    undone: () => design.undone,
    undo: (callId) => design.undo(callId),
  });
  registerDesignOnScreen({
    subscribe: () => () => undefined,
    shows: (ref) => ref.designId === design.openId,
    inSession: () => false,
  });
  const decision = {
    outcome: 'applied' as const,
    summary: 'Make it taller',
    tool: 'design' as const,
  };

  it("undoes through the designer's history, only in the bin designer", () => {
    useAskAiDecisions.getState().record('toolu_d', decision);
    const { rerender } = render(<AskAiDecisionRow callId="toolu_d" toolMode="designer" />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(design.undo).toHaveBeenCalledWith('toolu_d');
    rerender(<AskAiDecisionRow callId="toolu_d" toolMode="layout" />);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('offers no Undo once the change is not on top, or in a live shared layout', () => {
    useAskAiDecisions.getState().record('toolu_d', decision);
    design.onTop = false;
    const { unmount } = render(<AskAiDecisionRow callId="toolu_d" toolMode="designer" />);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    unmount();
    design.onTop = true;
    collab.isCollaborative = true;
    render(<AskAiDecisionRow callId="toolu_d" toolMode="designer" />);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('says Undone while the change is taken back, and Applied again after a Redo', () => {
    const height = { path: 'height', label: 'Height', from: '3', to: '6' };
    const groups = [{ group: 'size', label: 'Size', rows: [height] }];
    const rows = { tool: 'designer' as const, design: { designId: 'open' }, groups };
    useAskAiDecisions.getState().record('toolu_d', { ...decision, rows });
    render(<AskAiDecisionRow callId="toolu_d" toolMode="designer" />);
    moveDesign(true);
    expectUndone('Make it taller');
    expect(screen.getByText('Height')).toBeInTheDocument();
    moveDesign(false);
    expectApplied();
    expect(undoButton()).toBeInTheDocument();
  });

  it('stays Undone when a new edit follows the Undo, also with the row off screen', () => {
    useAskAiDecisions.getState().record('toolu_d', decision);
    moveDesign(true);
    moveDesign(null);
    render(<AskAiDecisionRow callId="toolu_d" toolMode="designer" />);
    expectUndone('Make it taller');
  });

  it('says Created for a new design, which no Undo takes back', () => {
    useAskAiDecisions.getState().record('toolu_n', { ...decision, created: true });
    render(<AskAiDecisionRow callId="toolu_n" toolMode="designer" />);
    expect(screen.getByText('Created')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  describe('an appearance change', () => {
    const appearance = { onTop: true, undo: vi.fn() };

    beforeEach(() => {
      appearance.onTop = true;
      appearance.undo.mockClear();
      registerChangeOwner('appearance', {
        subscribe: () => () => undefined,
        build: () => null,
        buildError: () => null,
        canUndo: () => appearance.onTop,
        undo: appearance.undo,
      });
      useAskAiDecisions
        .getState()
        .record('toolu_s', { outcome: 'applied', summary: 'Light theme', tool: 'appearance' });
    });

    it('offers its own Undo in any tool, also in a shared live room', () => {
      collab.isCollaborative = true;
      render(<AskAiDecisionRow callId="toolu_s" toolMode="layout" />);
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(appearance.undo).toHaveBeenCalledWith('toolu_s');
      expect(useHistoryStore.getState().past).toHaveLength(0);
    });

    it('hides Undo once a later edit owns the settings', () => {
      appearance.onTop = false;
      render(<AskAiDecisionRow callId="toolu_s" toolMode="designer" />);
      expect(screen.getByText('Applied')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    });
  });

  describe('a rename', () => {
    const rename = { onTop: true, undo: vi.fn() };

    beforeEach(() => {
      rename.onTop = true;
      rename.undo.mockClear();
      registerChangeOwner('rename', {
        subscribe: () => () => undefined,
        build: () => null,
        buildError: () => null,
        canUndo: () => rename.onTop,
        undo: rename.undo,
      });
      useAskAiDecisions
        .getState()
        .record('toolu_r', { outcome: 'applied', summary: 'Rename', tool: 'rename' });
    });

    it('offers its own Undo in any tool while the item has the new name', () => {
      render(<AskAiDecisionRow callId="toolu_r" toolMode="designer" />);
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(rename.undo).toHaveBeenCalledWith('toolu_r');
      expect(useHistoryStore.getState().past).toHaveLength(0);
    });

    it.each([true, false])('counts the Undo only when the names came back: %s', async (undone) => {
      const counted = vi.spyOn(changeOutcomes, 'changeUndone').mockReturnValue();
      rename.undo.mockResolvedValue(undone);
      render(<AskAiDecisionRow callId="toolu_r" toolMode="designer" />);
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(counted).not.toHaveBeenCalled();
      await act(() => Promise.resolve());
      expect(counted).toHaveBeenCalledTimes(undone ? 1 : 0);
      if (undone) expectUndone('Rename');
      else expectApplied();
      counted.mockRestore();
    });

    it('hides Undo once the item has another name', () => {
      rename.onTop = false;
      render(<AskAiDecisionRow callId="toolu_r" toolMode="layout" />);
      expect(screen.getByText('Applied')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    });
  });
});

describe('AskAiDecisionRow with the settings of its card', () => {
  const rows = {
    tool: 'baseplate' as const,
    layoutId: 'desk',
    groups: [
      {
        group: 'magnets',
        label: 'Magnets',
        rows: [{ path: 'magnetHoles', label: 'Magnet holes', from: 'Off', to: 'On' }],
      },
    ],
  };

  const onShowMe = vi.fn();
  const links = {
    showMe: { showMe: (label: string) => label === 'Magnet holes', title: 'Show this control' },
    onShowMe,
  };
  const linked = (): HTMLElement | null => screen.queryByRole('button', { name: /Magnet holes/ });

  it('keeps the list, with a button to each control while its layout is on screen', () => {
    useLayoutStore.setState({ activeLayoutId: layoutId('desk') });
    useAskAiDecisions
      .getState()
      .record('toolu_p', { outcome: 'applied', summary: 'Magnets', rows });
    const { rerender } = render(
      <AskAiDecisionRow callId="toolu_p" toolMode="baseplate" links={links} />
    );
    fireEvent.click(screen.getByRole('button', { name: /Magnet holes/ }));
    expect(onShowMe).toHaveBeenCalledWith('Magnet holes');

    rerender(<AskAiDecisionRow callId="toolu_p" toolMode="layout" links={links} />);
    expect(screen.getByText('Magnet holes')).toBeInTheDocument();
    expect(linked()).not.toBeInTheDocument();

    act(() => useLayoutStore.setState({ activeLayoutId: layoutId('shed') }));
    rerender(<AskAiDecisionRow callId="toolu_p" toolMode="baseplate" links={links} />);
    expect(linked()).not.toBeInTheDocument();
  });

  it('links the settings of a design change only while the designer shows that design', () => {
    useAskAiDecisions.getState().record('toolu_d', {
      outcome: 'applied',
      summary: 'Magnets',
      tool: 'design',
      rows: { ...rows, tool: 'designer', design: { designId: 'open', session: 1 } },
    });
    const { rerender } = render(
      <AskAiDecisionRow callId="toolu_d" toolMode="designer" links={links} />
    );
    expect(linked()).toBeInTheDocument();
    design.openId = 'another';
    rerender(<AskAiDecisionRow callId="toolu_d" toolMode="designer" links={{ ...links }} />);
    expect(linked()).not.toBeInTheDocument();
  });

  it('lists nothing for a set that did not apply', () => {
    useAskAiDecisions
      .getState()
      .record('toolu_q', { outcome: 'declined', summary: 'Magnets', rows });
    render(<AskAiDecisionRow callId="toolu_q" toolMode="baseplate" />);
    expect(screen.queryByText('Magnet holes')).not.toBeInTheDocument();
  });
});
