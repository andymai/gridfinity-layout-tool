import type { Cutout, CutoutArrayConfig } from '@/shared/types/bin';

export const testCutout = (id: string, overrides: Partial<Cutout> = {}): Cutout => ({
  id,
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 8,
  depth: 8,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

export const gridRepeat = (
  cols: number,
  rows: number,
  pitchX: number,
  pitchY: number
): CutoutArrayConfig => ({
  mode: 'grid',
  cols,
  rows,
  pitchX,
  pitchY,
  count: 1,
  radius: 0,
  startAngle: 0,
  rotateToCenter: false,
});

/**
 * One of each rule that decides what the generator cuts, on an 80 x 80 mm
 * floor with no two units touching: a repeat, a group whose repeat only one
 * member stores, a text caption in that group, a subtract pair, a floor-held
 * pocket, a through cut, a hidden cutout and a mesh imprint.
 */
export const MIXED_CUTOUTS: readonly Cutout[] = [
  testCutout('loose', { x: 2, y: 2, array: gridRepeat(2, 1, 12, 0) }),
  testCutout('b', { x: 30, y: 2, groupId: 'g1', array: gridRepeat(1, 3, 0, 12) }),
  testCutout('caption', { shape: 'text', x: 30, y: 2, groupId: 'g1', label: 'Bits' }),
  testCutout('big', { x: 50, y: 50, width: 20, depth: 20, groupId: 'g2', groupOp: 'subtract' }),
  testCutout('hole', {
    x: 57,
    y: 57,
    width: 6,
    depth: 6,
    groupId: 'g2',
    groupOp: 'subtract',
    zIndex: 1,
  }),
  testCutout('c', { x: 34, y: 2, groupId: 'g1' }),
  testCutout('floored', { x: 2, y: 30, cutDepth: 10, depthMode: 'floor', floorMm: 2 }),
  testCutout('through', { x: 2, y: 60, width: 6, depth: 6, cutDepth: 16, depthMode: 'through' }),
  testCutout('gone', { x: 20, y: 30, hidden: true }),
  testCutout('imprint', { shape: 'mesh', x: 20, y: 60, meshId: 'm1' }),
];
