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

function holdsTaper(params: Settings): boolean {
  const taper = valueAt(params, TAPER);
  return isPlain(taper) && (isSet(taper.bandHeight) || anySide(taper) || anySide(taper.angleDeg));
}

function setsAngle(change: Change): boolean {
  const value = change.path.startsWith(`${ANGLES}.`) ? change.value : valueFor(change, ANGLES);
  return typeof value === 'number' ? value !== 0 : anySide(value);
}

function restatesChamfer(set: readonly Change[], before: Settings, taper: Settings): boolean {
  return (
    names(set, `${TAPER}.profile`) &&
    isChamfer(taper) &&
    !set.some(({ path }) => path.startsWith(`${ANGLES}.`)) &&
    sameJson(taper.angleDeg, valueAt(before, ANGLES))
  );
}

const movesRim = (before: Settings, params: Settings, side: string): boolean =>
  valueAt(params, `overhang.${side}`) !== valueAt(before, `overhang.${side}`);

const leans = (taper: unknown): taper is Settings =>
  isPlain(taper) && taper.profile === 'draft' && taper.enabled !== false;

function withoutDraftFlare(set: readonly Change[], before: Settings, params: Settings): Settings {
  const old = valueAt(before, TAPER);
  const taper = valueAt(params, TAPER);
  const isOff = !isPlain(taper) || taper.enabled === false;
  if (!leans(old) || !isOff) return params;
  return SIDES.reduce((next, side) => {
    const path = `overhang.${side}`;
    const rim = valueAt(params, path);
    const inset = old[side];
    if (typeof rim !== 'number' || typeof inset !== 'number') return next;
    if (movesRim(before, params, side) || set.some((change) => change.path === path)) return next;
    return withValueAt(next, path, Math.max(0, Math.round((rim - inset) * 100) / 100));
  }, params);
}

function filledTaper(before: Settings, params: Settings, taper: Settings): Settings {
  const filled: Settings = { ...EMPTY_WALL_TAPER, ...taper };
  const old = valueAt(before, TAPER);
  if (filled.profile !== 'draft' || !isPlain(old)) return filled;
  const turnsOn = old.profile === 'draft' && old.enabled === false && filled.enabled !== false;
  const flare = (side: (typeof SIDES)[number]): unknown => {
    const inset = old[side] ?? 0;
    if (turnsOn) return movesRim(before, params, side) ? filled[side] : 0;
    if (isSet(filled[side]) && filled[side] !== inset) return filled[side];
    if (old.profile !== 'draft' && !isSet(valueAt(taper.angleDeg, side))) return 0;
    return old.enabled === false ? filled[side] : inset;
  };
  return {
    ...filled,
    left: flare('left'),
    right: flare('right'),
    front: flare('front'),
    back: flare('back'),
  };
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
  written: Settings
): Result<Settings, { readonly path: string; readonly reason: string }> {
  const params = withoutDraftFlare(set, before, written);
  const inTaper = set.filter(({ path }) => path === TAPER || path.startsWith(`${TAPER}.`));
  const change = inTaper.at(-1) ?? set.findLast(({ path }) => path === 'overhang');
  const taper = valueAt(params, TAPER);
  if (change === undefined || !isPlain(taper)) return ok(params);
  if (inTaper.length === 0 && sameJson(taper, valueAt(before, TAPER))) return ok(params);
  if (turnsOff(set, params, `${TAPER}.enabled`) || turnsOff(set, params, 'overhang.enabled')) {
    return ok(params);
  }
  const asked = inTaper.length > 0 ? inTaper : [change];
  const filled = withValueAt(params, TAPER, filledTaper(before, params, taper));
  if (asked.every(isZero) && holdsTaper(before)) return ok(filled);
  const asksFor = taper.profile ?? EMPTY_WALL_TAPER.profile;
  const profile = WALL_TAPER_PROFILES.find((known) => known === asksFor);
  if (profile === undefined) return ok(params);

  const asksAngle = set.some(setsAngle) && anySide(taper.angleDeg);
  const isDraft = profile === 'draft' || (asksAngle && !restatesChamfer(set, before, taper));
  const gaps = [
    ...(valueAt(params, 'overhang.enabled') === false ? ['overhang.enabled = true'] : []),
    ...(taper.enabled === false ? [`${TAPER}.enabled = true`] : []),
    ...(isDraft ? draftGaps(set, taper) : chamferGaps(taper)),
  ];
  if (gaps.length === 0) return ok(filled);
  const cause =
    isDraft && profile !== 'draft' && isChamfer(taper)
      ? `A ${profile} takes no angles. Leave ${ANGLES} out, or set these in the same change:`
      : 'This does not taper the wall, because settings are missing. Set these in the same change:';
  const rim = isDraft
    ? ''
    : ' A side tapers only inside its overhang, so make overhang.<side> at least as large.';
  return err({
    path: change.path,
    reason: `${cause} ${gaps.join('; ')}.${rim}`,
  });
}
