import { describe, expect, it } from 'vitest';
import type { Stretch } from './directMeshHoles';
import { mergeHoles } from './directMeshHoles';
import { circlePoints } from './directMeshShapes';

const AROUND = circlePoints(1, 4);
const round = (radius: number): number[] => AROUND.map(() => radius);
const stretch = (top: number, zTop: number, bottom: number, zBottom: number): Stretch => ({
  top: round(top),
  zTop,
  bottom: round(bottom),
  zBottom,
});
const profile = (hole: readonly Stretch[]): number[][] =>
  hole.map(({ top, zTop, bottom, zBottom }) => [top[0], zTop, bottom[0], zBottom]);

describe('mergeHoles', () => {
  it('is the wider hole at every depth', () => {
    const shaft = [stretch(1, 5, 1, 0)];
    const pocket = [stretch(3, 5, 3, 3)];
    expect(profile(mergeHoles(shaft, pocket))).toEqual([
      [3, 5, 3, 3],
      [1, 3, 1, 0],
    ]);
  });

  it('turns the corner at the depth where a cone gets narrower than the pocket', () => {
    const cone = [stretch(4, 5, 0.5, 1.5)];
    const pocket = [stretch(3, 5, 3, 2)];
    expect(profile(mergeHoles(cone, pocket))).toEqual([
      [4, 5, 3, 4],
      [3, 4, 3, 2],
      [1, 2, 0.5, 1.5],
    ]);
  });

  it('turns it at the depth of each direction where the pocket has ribs', () => {
    const cone = [stretch(4, 5, 0.5, 1.5)];
    const ribbed = [3, 2, 3, 2];
    const hole = mergeHoles(cone, [{ top: ribbed, zTop: 5, bottom: ribbed, zBottom: 1.5 }]);
    expect(hole.map(({ zTop, top }) => [zTop, top[0], top[1]])).toEqual([
      [5, 4, 4],
      [4, 3, 3],
      [3, 3, 2],
    ]);
  });
});
