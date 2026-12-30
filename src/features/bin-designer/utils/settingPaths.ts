import { REFUSED_DESIGN_PATHS } from '@/agent/changes/designChanges';
import type { SettingHint } from '@/agent/changes/designChanges';
import { valueAt } from '@/agent/changes/settingsPatch';
import { isRecord } from '@/shared/utils/isRecord';
import { settingKeys } from './settingSchema';

const isRefused = (path: string): boolean =>
  REFUSED_DESIGN_PATHS.some((root) => path === root || path.startsWith(`${root}.`));

const joined = (parent: string, key: string): string => (parent === '' ? key : `${parent}.${key}`);

/** The keys at a path that a design change may set. */
export const openKeys = (path: string): readonly string[] =>
  settingKeys(path).filter((key) => !isRefused(joined(path, key)));

/** Each setting that a design change may set, the settings of an object after the object. */
export const settingPaths = (from = ''): readonly string[] =>
  openKeys(from).flatMap((key) => {
    const path = joined(from, key);
    return [path, ...settingPaths(path)];
  });

// A list up to this length costs the reader less than a look at another place.
const SHORT_LIST = 60;

/**
 * The settings that `held` leaves out, as the text of the design tool lists
 * them: the keys of an object in braces, and one list for objects that leave
 * out the same keys.
 */
export function optionalSettingsText(held: unknown): string {
  const places = new Map<string, string[]>();
  const listed = new Map<string, string>();
  const braces = (path: string): string => {
    const keys = openKeys(path).map((key) => `${key}${braces(joined(path, key))}`);
    if (keys.length === 0) return '';
    const list = keys.join(', ');
    const first = listed.get(list) ?? path;
    listed.set(list, first);
    return ` {${first !== path && list.length > SHORT_LIST ? `as ${first}` : list}}`;
  };
  const visit = (path: string): void => {
    const keys = openKeys(path);
    const left = keys.filter((key) => valueAt(held, joined(path, key)) === undefined);
    if (left.length > 0) {
      const list = left.map((key) => `${key}${braces(joined(path, key))}`).join(', ');
      places.set(list, [...(places.get(list) ?? []), path]);
    }
    for (const key of keys) {
      if (isRecord(valueAt(held, joined(path, key)))) visit(joined(path, key));
    }
  };
  visit('');
  return [...places]
    .map(([list, paths]) => (paths[0] === '' ? list : `${paths.join(', ')}: ${list}`))
    .join('; ');
}

const pairsOf = (text: string): ReadonlySet<string> => {
  const plain = text.replaceAll('.', '').toLowerCase();
  return new Set(Array.from({ length: plain.length - 1 }, (_, i) => plain.slice(i, i + 2)));
};

/** How alike two names are, from 0 to 1: the share of their letter pairs that both have. */
function likeness(a: string, b: string): number {
  const [left, right] = [pairsOf(a), pairsOf(b)];
  const shared = [...left].filter((pair) => right.has(pair)).length;
  return (2 * shared) / Math.max(1, left.size + right.size);
}

const NEAREST_MAX = 3;
const NEAR = 0.5;
// A name from another object must be close to beat the settings of its own object.
const NEAR_ELSEWHERE = 0.7;
// The same words with the dot in another place, such as labelEnabled for label.enabled.
const SAME_WORDS = 0.85;
const OWN_OBJECT_FIRST = 0.2;

/**
 * Real settings for the refusal of `path`, whose last key is not a setting:
 * the ones with the nearest names, and all of its object when none of them is in it.
 */
export function suggestSettings(path: string): SettingHint {
  const split = (whole: string): readonly [string, string] => {
    const cut = whole.lastIndexOf('.');
    return cut < 0 ? ['', whole] : [whole.slice(0, cut), whole.slice(cut + 1)];
  };
  const [parent, key] = split(path);
  const near = settingPaths().flatMap((other) => {
    if (path.startsWith(`${other}.`)) return [];
    const [otherParent, otherKey] = split(other);
    const own = otherParent === parent;
    const whole = likeness(path, other);
    const score = Math.max(likeness(key, otherKey), !own && whole >= SAME_WORDS ? whole : 0);
    if (score < (own || parent === '' ? NEAR : NEAR_ELSEWHERE)) return [];
    return [{ path: other, key: otherKey, score: score + (own ? OWN_OBJECT_FIRST : 0) }];
  });
  near.sort((a, b) => b.score - a.score);
  const nearest = near
    .filter((one, i) => near.findIndex((other) => other.key === one.key) === i)
    .slice(0, NEAREST_MAX)
    .map((one) => one.path);
  const inside = nearest.some((one) => split(one)[0] === parent);
  return { nearest, keys: inside || parent === '' ? [] : openKeys(parent) };
}
