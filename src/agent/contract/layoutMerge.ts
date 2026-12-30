import { z } from 'zod';

const count = z.number().int().min(0).max(100_000);
const units = z.number().min(0).max(1000);
const TOO_LARGE = z.enum(['too-large', 'footprint-too-large']);

const mergeRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('too-few-bins'), count }).strict(),
  z.object({ kind: z.literal('grid-overflow'), cols: count, rows: count, max: count }).strict(),
  z.object({ kind: z.literal('no-grid'), max: count }).strict(),
  z.object({ kind: TOO_LARGE, width: units, depth: units, max: count }).strict(),
  z.object({ kind: z.literal('invalid-params') }).strict(),
  z.object({ kind: z.literal('unknown-bins'), count }).strict(),
  z.object({ kind: z.literal('in-stash'), count }).strict(),
  z.object({ kind: z.literal('other-layers'), layers: count }).strict(),
]);
type MergeRefusal = z.infer<typeof mergeRefusal>;

export const layoutMerge = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('merges'),
      width: units,
      depth: units,
      height: units,
      compartments: count,
      fromEmptySpace: count,
      taller: count,
      loseShape: count,
      inTheWay: count,
      inPieces: z.boolean(),
    })
    .strict(),
  z.object({ outcome: z.literal('refused'), reason: mergeRefusal }).strict(),
  z.object({ outcome: z.literal('unavailable') }).strict(),
]);
export type LayoutMerge = z.infer<typeof layoutMerge>;

function refusalText(reason: MergeRefusal): string {
  switch (reason.kind) {
    case 'too-few-bins':
      return `the list names ${reason.count} different ${reason.count === 1 ? 'bin' : 'bins'}, and a merge takes 2 bins or more.`;
    case 'grid-overflow':
      return `they need a grid of ${reason.cols} x ${reason.rows} compartments, and a merged bin takes at most ${reason.max} columns and ${reason.max} rows. Each different bin edge needs its own grid line. A merge of fewer bins can need a smaller grid.`;
    case 'no-grid':
      return `some walls between them stand too close together for the size of the new bin, so no grid of at most ${reason.max} columns and ${reason.max} rows can hold them. A merge of fewer bins can work.`;
    case 'too-large':
      return `the new bin would be ${reason.width} x ${reason.depth} units, and a bin takes at most ${reason.max} units on a side.`;
    case 'footprint-too-large':
      return `the new bin would be ${reason.width} x ${reason.depth} units, and a bin takes at most ${reason.max} square units in all.`;
    case 'invalid-params':
      return 'the bin designer does not take a bin with the settings of the new bin.';
    case 'unknown-bins':
      return `the layout does not have ${reason.count} of the ids. Take the ids from this read. The merge itself was not checked.`;
    case 'in-stash':
      return `${reason.count} of them ${reason.count === 1 ? 'is' : 'are'} in the stash, and a merge takes only bins on the grid. The merge itself was not checked.`;
    case 'other-layers':
      return `they are on ${reason.layers} layers, and a merge takes bins of one layer. The merge itself was not checked.`;
  }
}

const IN_THE_WAY =
  'With other bins in the way, the app does not create it yet: the reader first adds them to the merge or moves them to the stash, with the buttons in the merge window. When they join the merge, check again with their ids.';

export function formatLayoutMerge(merge: LayoutMerge): string {
  if (merge.outcome === 'unavailable') {
    return 'Merge check: the app could not check the merge of these bins. Say that you could not check it, and never that the merge works.';
  }
  if (merge.outcome === 'refused') {
    return `Merge check: the app cannot merge these bins: ${refusalText(merge.reason)}`;
  }
  return [
    `Merge check: the bins can become one bin of ${merge.width} x ${merge.depth} units, ${merge.height}u high, with ${merge.compartments} compartments.`,
    `Compartments from empty space: ${merge.fromEmptySpace}. Bins that get taller: ${merge.taller}. Bins that lose the shape of their linked design: ${merge.loseShape}. Other bins in the way: ${merge.inTheWay}. ${merge.inPieces ? 'It prints in pieces, because it is larger than the print bed.' : 'It prints in one piece.'}`,
    ...(merge.inTheWay > 0 ? [IN_THE_WAY] : []),
  ].join('\n');
}
