import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  clearGhostPockets,
  showGhostPockets,
  useGhostPockets,
} from '@/features/bin-designer/store/ghostPockets';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { Cutout } from '@/features/bin-designer/types';
import { useGhostPocketMarks } from './useGhostPocketMarks';

const pocket = (id: string, x: number): Cutout => ({
  id,
  shape: 'circle',
  x,
  y: 10,
  width: 12,
  depth: 12,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
});

describe('useGhostPocketMarks', () => {
  const board = [pocket('a', 10), pocket('b', 40)];

  beforeEach(() => {
    clearGhostPockets();
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('draws what the store shows, and nothing once it is cleared', () => {
    const { result } = renderHook(() => useGhostPocketMarks('bin', board, undefined));
    expect(result.current).toBeNull();

    act(() =>
      showGhostPockets({
        target: 'bin',
        added: [pocket('c', 70)],
        moved: [{ ...pocket('a', 10), y: 50 }],
        removed: ['b'],
      })
    );
    expect(result.current?.arriving).toHaveLength(2);
    expect(result.current?.moves).toHaveLength(1);
    expect(result.current?.leaving).toHaveLength(1);
    expect(result.current?.strikes).toHaveLength(1);

    act(() => clearGhostPockets());
    expect(result.current).toBeNull();
  });

  it('draws nothing on the other board', () => {
    const { result } = renderHook(() => useGhostPocketMarks('lid', board, undefined));
    act(() =>
      showGhostPockets({ target: 'bin', added: [pocket('c', 70)], moved: [], removed: [] })
    );
    expect(useGhostPockets.getState().ghosts).not.toBeNull();
    expect(result.current).toBeNull();
  });

  it('leaves the design, its history and its save alone', () => {
    const before = useDesignerStore.getState();
    act(() =>
      showGhostPockets({ target: 'bin', added: [pocket('c', 70)], moved: [], removed: ['a'] })
    );
    act(() => clearGhostPockets());
    const after = useDesignerStore.getState();
    expect(after.params).toBe(before.params);
    expect(after.history).toBe(before.history);
    expect(after.generation).toBe(before.generation);
  });
});
