import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { WALL_TAPER_PROFILES } from '@/core/types';
import { EMPTY_WALL_TAPER } from '@/shared/utils/overhang';
import { sameJson } from '@/shared/utils/stableJson';
import { valueAt, withValueAt } from '@/agent/changes/settingsPatch';

type Settings = Record<string, unknown>;
type Change = { readonly path: string; readonly value?: unknown };

const TAPER = 'overhang.taper';
const ANGLES = `${TAPER}.angleDeg`;
const SIDES = ['left', 'right', 'front', 'back'] as const;

const isPlain = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isSet = (value: unknown): boolean => value !== undefined && value !== 0;
const anySide = (sides: unknown): boolean => SIDES.some((side) => isSet(valueAt(sides, side)));

const valueFor = ({ path, value }: Change, target: string): unknown => {
  if (path === target) return value;
  return target.startsWith(`${path}.`) ? valueAt(value, target.slice(path.length + 1)) : undefined;
};
const names = (set: readonly Change[], target: string): boolean =>
  set.some(
    (change) => change.path.startsWith(`${target}.`) || valueFor(change, target) !== undefined
  );
const turnsOff = (set: readonly Change[], params: Settings, target: string): boolean =>
  valueAt(params, target) === false && names(set, target);

const isChamfer = (taper: Settings): boolean => isSet(taper.bandHeight) && anySide(taper);

function leans(params: Settings): boolean {
  const taper = valueAt(params, TAPER);
  if (!isPlain(taper) || taper.enabled === false) return false;
  if (valueAt(params, 'overhang.enabled') === false) return false;
  return taper.profile === 'draft' ? anySide(taper.angleDeg) : isChamfer(taper);
}

const allZero = (sides: unknown): boolean => SIDES.every((side) => valueAt(sides, side) === 0);

function isZero(change: Change): boolean {
  if (change.value === 0) return true;
  if (change.path === ANGLES) return allZero(change.value);
  const taper = valueFor(change, TAPER);
  if (!isPlain(taper)) return false;
  return taper.profile === 'draft'
    ? allZero(taper.angleDeg)
    : allZero(taper) && !anySide(taper.angleDeg);
}

function draftGaps(set: readonly Change[], taper: Settings): string[] {
  const gaps = taper.profile === 'draft' ? [] : [`${TAPER}.profile = "draft"`];
  if (!anySide(taper.angleDeg)) {
    return [...gaps, `${ANGLES} with left, right, front and back in degrees, one or more above 0`];
  }
  const absent = SIDES.filter((side) => valueAt(taper.angleDeg, side) === undefined);
  const wholeAngles = set.some((change) => isPlain(valueFor(change, ANGLES)));
  return wholeAngles && absent.length > 0
    ? [...gaps, `${ANGLES}.${absent.join(', ')} in degrees`]
    : gaps;
}

function chamferGaps(taper: Settings): string[] {
  return [
    ...(isSet(taper.bandHeight) ? [] : [`${TAPER}.bandHeight in mm, above 0`]),
    ...(anySide(taper) ? [] : [`${TAPER}.left, right, front or back in mm, above 0`]),
  ];
}

export function withWallTaper(
  set: readonly Change[],
  before: Settings,
  params: Settings
): Result<Settings, { readonly path: string; readonly reason: string }> {
  const inTaper = set.filter(({ path }) => path === TAPER || path.startsWith(`${TAPER}.`));
  const change = inTaper.at(-1) ?? set.findLast(({ path }) => path === 'overhang');
  const taper = valueAt(params, TAPER);
  if (change === undefined || !isPlain(taper)) return ok(params);
  if (inTaper.length === 0 && sameJson(taper, valueAt(before, TAPER))) return ok(params);
  if (turnsOff(set, params, `${TAPER}.enabled`) || turnsOff(set, params, 'overhang.enabled')) {
    return ok(params);
  }
  const asked = inTaper.length > 0 ? inTaper : [change];
  if (asked.every(isZero) && leans(before)) return ok(params);
  const profile = taper.profile ?? EMPTY_WALL_TAPER.profile;
  if (!WALL_TAPER_PROFILES.some((known) => known === profile)) return ok(params);

  const asksAngle = names(set, ANGLES) && anySide(taper.angleDeg);
  const asksChamfer = names(set, `${TAPER}.profile`) && isChamfer(taper);
  const isDraft = profile === 'draft' || (asksAngle && !asksChamfer);
  const gaps = [
    ...(valueAt(params, 'overhang.enabled') === false ? ['overhang.enabled = true'] : []),
    ...(taper.enabled === false ? [`${TAPER}.enabled = true`] : []),
    ...(isDraft ? draftGaps(set, taper) : chamferGaps(taper)),
  ];
  if (gaps.length === 0) {
    return ok(withValueAt(params, TAPER, { ...EMPTY_WALL_TAPER, ...taper }));
  }
  const rim = isDraft
    ? ''
    : ' A side tapers only inside its overhang, so make overhang.<side> at least as large.';
  return err({
    path: change.path,
    reason: `This does not taper the wall, because settings are missing. Set these in the same change: ${gaps.join('; ')}.${rim}`,
  });
}
