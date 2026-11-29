import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import { AskAiDecisionRow } from './AskAiDecisionRow';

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

  it('hides Undo once a later edit is on top', () => {
    useHistoryStore.getState().push(layout, 'layout.applyChangeSet');
    useAskAiDecisions.getState().record('toolu_a', applied, useHistoryStore.getState().past.at(-1));
    render(<AskAiDecisionRow callId="toolu_a" />);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    act(() => useHistoryStore.getState().push(layout, 'bin.update'));
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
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
