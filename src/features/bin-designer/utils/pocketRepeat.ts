import { pocketRepeat } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { arrayFieldBounds, canArray, defaultArrayConfig } from '@/shared/utils/cutoutArray';
import { MAX_ARRAY_INSTANCES } from '../types';
import type { Cutout, CutoutArrayConfig } from '../types';

const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * The update that the Repeat section writes for one pocket: a repeat of the
 * pocket on the floor, or none. The editor's fields stop at what fits from
 * where the pocket stands, so a repeat past that gets the limit as the reason.
 */
export function repeatPatch(
  pocket: Cutout,
  value: unknown,
  floor: { readonly width: number; readonly depth: number }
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
  const asked = parsed.data;
  const labels = pocket.array?.labels;
  const config: CutoutArrayConfig = {
    ...(pocket.array ?? defaultArrayConfig(pocket.width, pocket.depth)),
    ...asked,
    ...(labels === undefined ? {} : { labels }),
  };
  const bounds = arrayFieldBounds(pocket, floor.width, floor.depth, config);
  if (asked.mode === 'radial') {
    return asked.radius <= bounds.maxRadius
      ? ok({ array: config })
      : err(
          `The ring is centered on the pocket, and a radius of ${round(bounds.maxRadius)} mm at most stays on the floor from where the pocket stands.`
        );
  }
  if (asked.cols > bounds.maxCols || asked.rows > bounds.maxRows) {
    return err(
      `From where the pocket stands and at this pitch, the floor holds ${bounds.maxCols} columns with these rows, and ${bounds.maxRows} rows with these columns, at most. A repeat grows toward +x and +y from the pocket, and has ${MAX_ARRAY_INSTANCES} copies at most.`
    );
  }
  return ok({ array: config });
}
