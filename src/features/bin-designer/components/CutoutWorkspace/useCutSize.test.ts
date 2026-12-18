import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Cutout } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useCutSize } from './useCutSize';

const pocket = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'p',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 40,
  depth: 20,
  cutDepth: 20,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  chamferWidth: 1,
  ...overrides,
});

function seed(cutouts: Cutout[]): void {
  const { params } = useDesignerStore.getState();
  useDesignerStore.getState().setParams({
    width: 3,
    depth: 3,
    height: 6,
    style: 'solid',
    base: { ...params.base, solid: true },
    cutouts,
  });
}

describe('useCutSize', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('sizes the cutout as the fields show it, not as it is stored', () => {
    seed([pocket()]);
    const { result } = renderHook(() => useCutSize(pocket({ width: 50 })));
    expect(result.current).toEqual({ wall: '50 × 20 mm', rim: '52 × 22 mm' });
  });

  it('drops the rim of a pocket that opens onto a tray floor', () => {
    const slot = pocket({ id: 's', x: 25, y: 25, width: 30, depth: 10, cutDepth: 8 });
    seed([pocket({ id: 't', width: 60, depth: 40, cutDepth: 6, chamferWidth: 0 }), slot]);
    const { result } = renderHook(() => useCutSize(slot));
    expect(result.current).toBeNull();
  });
});
