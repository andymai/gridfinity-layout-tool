import { describe, it, expect, vi } from 'vitest';
import type { Cutout } from '@/features/bin-designer/types';
import { handleGroupScaleMove } from './groupScaleHandler';
import type { InteractionMode } from '../useCutoutInteraction';
import type { BinBounds, DeadZoneRef, PreviewMap } from './types';

type GroupScalingMode = Extract<InteractionMode, { type: 'group-scaling' }>;

// 2×2 mask, top-right cell empty: the notch is x ≥ 50, y ≥ 50.
const L_MASK: BinBounds = {
  binWidth: 100,
  binDepth: 100,
  cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
  maskCellSize: { cellMmX: 50, cellMmY: 50 },
};

const squarePath = (x: number, y: number, size: number) =>
  [
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size },
  ].map((p) => ({ ...p, handleIn: null, handleOut: null, symmetric: false }));

const PAST_DEAD_ZONE: DeadZoneRef = { current: true };

function pathCutout(id: string, x: number, y: number): Cutout {
  return {
    id,
    shape: 'path',
    x,
    y,
    width: 20,
    depth: 20,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: 'g-1',
    path: squarePath(x, y, 20),
  };
}

function makeMode(
  cutouts: readonly Cutout[],
  center: { x: number; y: number },
  startDist: number
): GroupScalingMode {
  const initialStates = new Map(
    cutouts.map((c) => [c.id, { x: c.x, y: c.y, width: c.width, depth: c.depth }])
  );
  return { type: 'group-scaling', startDist, center, initialStates };
}

function capture(): { setPreview: (p: PreviewMap) => void; get preview(): PreviewMap | null } {
  let preview: PreviewMap | null = null;
  return {
    setPreview: vi.fn((p: PreviewMap) => {
      preview = p;
    }),
    get preview() {
      return preview;
    },
  };
}

describe('handleGroupScaleMove', () => {
  const members = [pathCutout('a', 10, 10), pathCutout('b', 30, 10)];
  const center = { x: 30, y: 20 };

  it('scales each member about the group centre', () => {
    const setters = capture();

    handleGroupScaleMove(
      makeMode(members, center, 10),
      { mmX: 45, mmY: 20 },
      members,
      L_MASK,
      PAST_DEAD_ZONE,
      setters
    );

    expect(setters.preview?.get('a')).toMatchObject({ x: 0, y: 5, width: 30, depth: 30 });
    expect(setters.preview?.get('b')).toMatchObject({ x: 30, y: 5, width: 30, depth: 30 });
  });

  // The store scales a path's absolute points to the new box on commit, so the
  // fit has to be tested on the scaled outline.
  it('stops a scale step that grows a path member into the notch', () => {
    const setters = capture();

    handleGroupScaleMove(
      makeMode(members, center, 10),
      { mmX: 60, mmY: 20 },
      members,
      L_MASK,
      PAST_DEAD_ZONE,
      setters
    );

    expect(setters.setPreview).not.toHaveBeenCalled();
  });
});
