import { pocketOpenSides } from '@/agent/contract';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { cradleOpensSide } from '@/shared/utils/cutoutCradle';
import { normalizeOpenSides, openSideBlocker } from '@/shared/utils/cutoutOpenSides';
import type { OpenSideBlocker } from '@/shared/utils/cutoutOpenSides';
import { isCradle } from '../types';
import type { BinParams, Cutout } from '../types';

const BLOCKS: Readonly<Record<OpenSideBlocker, string>> = {
  shape: 'A text pocket opens no wall.',
  cradleAngle:
    'A cradle opens a wall only when it is square to the bin. Set rotation to 0, 90, 180 or 270.',
  cradleGroup: 'A group with a cradle opens no wall.',
  grouped: 'A group with a repeat opens no wall.',
  lean: 'A leaning pocket opens no wall. Set leanDeg to 0 first.',
  host: 'Only a solid bin has pockets that open a wall.',
  taper: 'No pocket opens a tapered wall.',
};

/** The update that the open side chips of the inspector write, where the chips are live. */
export function openSidesPatch(
  pocket: Cutout,
  value: unknown,
  design: BinParams
): Result<Partial<Cutout>, string> {
  if (value === null) return ok({ openSides: undefined });
  const blocker = openSideBlocker(pocket, design);
  if (blocker !== null) return err(BLOCKS[blocker]);
  const parsed = pocketOpenSides.safeParse(value);
  if (!parsed.success || parsed.data === null) {
    const issue = parsed.error?.issues.at(0);
    return err(`openSides ${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'not a list'}`);
  }
  const sides = parsed.data;
  if (new Set(sides.map((s) => s.side)).size < sides.length) {
    return err('openSides names each wall once.');
  }
  if (isCradle(pocket)) {
    if (sides.some((s) => !cradleOpensSide(pocket, s.side))) {
      return err(
        'A cradle opens only the walls at its two ends: front and back at rotation 0 or 180, left and right at 90 or 270.'
      );
    }
    if (sides.some((s) => s.widthMm !== undefined)) {
      return err('A cradle opens at its full width. Leave widthMm out.');
    }
  }
  return ok({ openSides: normalizeOpenSides(sides) });
}
