import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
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

const TRAY = pocket({ id: 't', width: 60, depth: 40, cutDepth: 6, chamferWidth: 0 });
const SLOT = pocket({ id: 's', x: 25, y: 25, width: 30, depth: 10, cutDepth: 8 });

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
    const stored = pocket();
    const patch = { width: 50 };
    seed([stored]);
    const { result } = renderHook(() => useCutSize(stored, patch));
    expect(result.current).toEqual({ wall: '50 × 20 mm', rim: '52 × 22 mm' });
  });

  it('drops the rim of a pocket that opens onto a tray floor', () => {
    seed([TRAY, SLOT]);
    const { result } = renderHook(() => useCutSize(SLOT, undefined));
    expect(result.current).toBeNull();
  });

  it('keeps the rim in a hidden tray, which the worker does not cut', () => {
    seed([{ ...TRAY, hidden: true }, SLOT]);
    const { result } = renderHook(() => useCutSize(SLOT, undefined));
    expect(result.current).toEqual({ wall: '30 × 10 mm', rim: '32 × 12 mm' });
  });

  it('follows a drag that moves the pocket into a tray', async () => {
    const outside = { ...SLOT, x: 80, y: 80 };
    const inside = { x: SLOT.x, y: SLOT.y };
    seed([TRAY, outside]);
    const { result, rerender } = renderHook(
      ({ patch }: { patch: Partial<Cutout> | undefined }) => useCutSize(outside, patch),
      { initialProps: { patch: undefined as Partial<Cutout> | undefined } }
    );
    expect(result.current?.rim).toBe('32 × 12 mm');
    rerender({ patch: inside });
    await waitFor(() => expect(result.current).toBeNull());
  });
});
