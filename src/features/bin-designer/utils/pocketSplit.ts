import { pocketSplit } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { cutoutDepthFrame, cutoutFloorRange, resolveCutoutDepth } from '@/shared/utils/cutoutDepth';
import { splitBlockedReason, splitSides } from '@/shared/utils/cutoutSplit';
import type { SplitBlock } from '@/shared/utils/cutoutSplit';
import type { BinParams, Cutout, CutoutSplit } from '../types';

const BLOCKS: Readonly<Record<SplitBlock, string>> = {
  shape:
    'This pocket takes no split: a mesh, text or knife pocket, a finger cut and a cradle have one depth.',
  group: 'A pocket in a group takes no split.',
  tilt: 'A leaning pocket takes no split. Set leanDeg to 0 first.',
  through: 'A pocket that cuts through takes no split. Set depthMode to fixed or floor first.',
};

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * The split that a line drawn across one pocket in the editor makes, with the
 * depth of side B. The line is in the pocket's own frame, and the stored ends
 * are where it meets the outline, as the editor stores them.
 */
export function splitPatch(
  pocket: Cutout,
  value: unknown,
  design: BinParams
): Result<Partial<Cutout>, string> {
  if (value === null) return ok({ split: undefined });
  const blocked = splitBlockedReason(pocket);
  if (blocked !== null) return err(BLOCKS[blocked]);
  const parsed = pocketSplit.safeParse(value);
  if (!parsed.success || parsed.data === null) {
    const issue = parsed.error?.issues.at(0);
    return err(`split ${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'not a split'}`);
  }
  const asked = parsed.data;
  const line = {
    a: { x: asked.a[0], y: asked.a[1] },
    b: { x: asked.b[0], y: asked.b[1] },
  };
  const sides = splitSides(pocket, line);
  if (sides === 'small') {
    return err('The line leaves a sliver on one side. Move it toward the middle of the pocket.');
  }
  if (sides === 'crossings') {
    return err(
      `The line from a to b must cross the outline of the pocket two times, and no more. The points are in mm from the middle of the pocket, before its rotation, and this pocket is ${pocket.width} by ${pocket.depth} mm.`
    );
  }
  const [a, b] = sides.ends;
  const ends = { a: { x: round3(a.x), y: round3(a.y) }, b: { x: round3(b.x), y: round3(b.y) } };
  const frame = cutoutDepthFrame(design);
  const same = 'Side B has the depth of the pocket, so the split would do nothing.';
  if (asked.floorMm !== undefined) {
    const range = cutoutFloorRange(frame);
    if (asked.floorMm < range.min || asked.floorMm > range.max) {
      return err(`floorMm is in mm, from ${range.min} to ${range.max} in this bin.`);
    }
    const held = { depthMode: 'floor', floorMm: asked.floorMm } as const;
    const cutDepth = resolveCutoutDepth({ ...pocket, ...held }, frame);
    if (Math.abs(cutDepth - pocket.cutDepth) < 1e-6) {
      return err(`${same} A floorMm of ${asked.floorMm} gives ${cutDepth} mm.`);
    }
    const split: CutoutSplit = { ...ends, cutDepth, ...held };
    return ok({ split });
  }
  const cutDepth = asked.cutDepth ?? pocket.cutDepth;
  if (cutDepth > frame.fillDepthMm) {
    return err(`The cutDepth of side B reaches the fill depth, ${frame.fillDepthMm} mm, at most.`);
  }
  if (Math.abs(cutDepth - pocket.cutDepth) < 1e-6) return err(same);
  return ok({ split: { ...ends, cutDepth } });
}
