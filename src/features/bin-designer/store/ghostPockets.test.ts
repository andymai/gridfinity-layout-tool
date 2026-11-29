import { describe, it, expect, beforeEach } from 'vitest';
import type { Cutout } from '@/features/bin-designer/types';
import { useDesignerStore } from './designer';
import { clearGhostPockets, showGhostPockets, useGhostPockets } from './ghostPockets';

const pocket: Cutout = {
  id: 'p',
  shape: 'rectangle',
  x: 5,
  y: 5,
  width: 10,
  depth: 10,
  cutDepth: 4,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
};

describe('ghost pockets', () => {
  beforeEach(() => {
    clearGhostPockets();
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('shows one proposal at a time and clears it', () => {
    const first = { target: 'bin' as const, added: [pocket], moved: [], removed: [] };
    const second = { target: 'bin' as const, added: [], moved: [], removed: ['p'] };
    showGhostPockets(first);
    expect(useGhostPockets.getState().ghosts).toBe(first);
    showGhostPockets(second);
    expect(useGhostPockets.getState().ghosts).toBe(second);
    clearGhostPockets();
    expect(useGhostPockets.getState().ghosts).toBeNull();
  });

  it('never writes the design or its undo history', () => {
    const before = useDesignerStore.getState();
    showGhostPockets({ target: 'bin', added: [pocket], moved: [pocket], removed: ['p'] });
    clearGhostPockets();
    expect(useDesignerStore.getState().params).toBe(before.params);
    expect(useDesignerStore.getState().history).toBe(before.history);
  });
});
