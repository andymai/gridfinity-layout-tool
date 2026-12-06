import { CHECK_LIMITS, pocketRepeat } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import {
  arrayFieldBounds,
  arrayInstanceCount,
  canArray,
  defaultArrayConfig,
  expandCutoutArray,
} from '@/shared/utils/cutoutArray';
import type { Cutout, CutoutArrayConfig } from '../types';

const EDGE_MM = 1e-6;

/**
 * The update that the Repeat section writes for one pocket: a repeat of the
 * pocket on the floor, or none. `others` is the count of the copies that the
 * other pockets of the design make.
 */
export function repeatPatch(
  pocket: Cutout,
  value: unknown,
  floor: { readonly width: number; readonly depth: number },
  others: number
): Result<Partial<Cutout>, string> {
  if (value === null) return ok({ array: undefined });
  if (!canArray(pocket)) {
    return err(
      pocket.shape === 'path'
        ? 'A pocket of shape path takes no repeat. Add a pocket for each copy.'
        : 'A pocket in a group takes no repeat of its own.'
    );
  }
  const parsed = pocketRepeat.safeParse(value);
  if (!parsed.success || parsed.data === null) {
    const issue = parsed.error?.issues.at(0);
    return err(`repeat ${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'not a repeat'}`);
  }
  const { labels: given, ...asked } = parsed.data;
  const labels = given === undefined ? pocket.array?.labels : (given ?? undefined);
  const { labels: _old, ...old } = pocket.array ?? defaultArrayConfig(pocket.width, pocket.depth);
  const config: CutoutArrayConfig = {
    ...old,
    ...asked,
    ...(labels === undefined ? {} : { labels }),
  };
  const copies = arrayInstanceCount(config);
  if (given && given.length > copies) {
    return err(`labels has ${given.length} names, and the repeat makes ${copies} copies.`);
  }
  // An arrange tool later in the call checks each pair of copies, so the limit of a design holds here.
  if (others + copies > CHECK_LIMITS.POCKET_COPIES) {
    return err(
      `A design has ${CHECK_LIMITS.POCKET_COPIES} pocket copies at most, and its other pockets make ${others}. Give fewer copies.`
    );
  }
  const bounds = arrayFieldBounds(pocket, floor.width, floor.depth, config);
  if (asked.mode !== 'radial' && (asked.cols > bounds.maxCols || asked.rows > bounds.maxRows)) {
    return err(
      `From where the pocket stands and at this pitch, the floor holds ${bounds.maxCols} columns with these rows, and ${bounds.maxRows} rows with these columns, at most. A repeat grows toward +x and +y from the pocket.`
    );
  }
  // The pocket is the first copy on a ring, so the editor's radius limit does not hold each copy.
  const off = expandCutoutArray({ ...pocket, array: config }).some(
    (copy) =>
      copy.x < -EDGE_MM ||
      copy.y < -EDGE_MM ||
      copy.x + copy.width > floor.width + EDGE_MM ||
      copy.y + copy.depth > floor.depth + EDGE_MM
  );
  if (off) {
    return err(
      asked.mode === 'radial'
        ? 'A copy of the ring would leave the floor. The pocket is the first copy, at startAngle on the ring, and the center of the ring is one radius from it. Give a smaller radius, another startAngle, or move the pocket.'
        : 'A copy would leave the floor. Give fewer copies or a smaller pitch, or move the pocket.'
    );
  }
  return ok({ array: config });
}
