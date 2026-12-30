import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { registerChangeOwner } from '../adapter';
import { useAskAiDecisions } from '../store/askAiDecisions';
import { useChangeUndo } from './useChangeUndo';

const collab = vi.hoisted(() => ({ isCollaborative: false }));
vi.mock('@/shared/hooks/useCollabMode', () => ({ useCollabMode: () => collab }));

const before = createTestLayout({ name: 'Before' });
const undo = vi.fn(() => true);

beforeEach(() => {
  resetAllStores();
  useHistoryStore.getState().clear();
  collab.isCollaborative = false;
  undo.mockClear();
  registerChangeOwner('design', {
    subscribe: () => () => undefined,
    build: () => null,
    buildError: () => null,
    canUndo: () => true,
    undo,
  });
});

function layoutChange(): void {
  useLayoutStore.setState({ layout: { ...before, name: 'After' } });
  useHistoryStore.getState().push(before, 'layout.applyChangeSet');
  const step = useHistoryStore.getState().past.at(-1);
  useAskAiDecisions.getState().record('toolu_a', { outcome: 'applied', summary: 'x' }, step);
}

describe('useChangeUndo', () => {
  it('takes back a layout change while its step is on top', () => {
    layoutChange();
    const { result } = renderHook(() => useChangeUndo('toolu_a', {}, 'baseplate'));
    act(() => result.current.undo?.());
    expect(useLayoutStore.getState().layout.name).toBe('Before');
    expect(result.current).toEqual({ onTop: false, undo: null });
  });

  it('ends with a later step', () => {
    layoutChange();
    const { result } = renderHook(() => useChangeUndo('toolu_a', {}, 'layout'));
    expect(result.current.onTop).toBe(true);
    act(() => useHistoryStore.getState().push(before, 'bin.add'));
    expect(result.current).toEqual({ onTop: false, undo: null });
  });

  it('knows a change on top in a shared room, and offers nothing there', () => {
    layoutChange();
    collab.isCollaborative = true;
    const { result } = renderHook(() => useChangeUndo('toolu_a', {}, 'layout'));
    expect(result.current).toEqual({ onTop: true, undo: null });
  });

  it.each([
    ['designer', false, true],
    ['layout', false, false],
    ['designer', true, false],
  ] as const)('of a design in the %s tool, made new: %s, is %s', (mode, created, offered) => {
    const { result } = renderHook(() =>
      useChangeUndo('toolu_d', { tool: 'design', created }, mode)
    );
    expect(result.current.onTop).toBe(offered);
    result.current.undo?.();
    expect(undo).toHaveBeenCalledTimes(offered ? 1 : 0);
  });
});
