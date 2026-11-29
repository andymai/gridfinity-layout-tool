import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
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

beforeEach(() => {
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

  it('lets go of the undo steps of the rows that it drops', () => {
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    const step = useHistoryStore.getState().past.at(-1);
    useAskAiDecisions.getState().record('toolu_first', applied, step);
    expect(undoStepOf('toolu_first')).toBe(layout);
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

  it('shows nothing for a call without a decision', () => {
    const { container } = render(<AskAiDecisionRow callId="toolu_none" />);
    expect(container).toBeEmptyDOMElement();
  });
});
