/**
 * Whether a dotted path stays within the lists it passes through: an index may
 * name an item or the end of its list, and no more than `maxItems` in all.
 */
// A plain index only: "01" would write item 1 and read a key named "01".
const INDEX = /^(0|[1-9]\d*)$/;

export function pathFits(settings: unknown, path: string, maxItems: number): boolean {
  let at: unknown = settings;
  for (const key of path.split('.')) {
    if (Array.isArray(at)) {
      if (!INDEX.test(key)) return false;
      const index = Number(key);
      if (index > at.length || index >= maxItems) return false;
    }
    if (at === null || typeof at !== 'object') return true;
    at = (at as Record<string, unknown>)[key];
  }
  return true;
}

/** A value at a dotted path of plain settings, or undefined when the path is not there. */
export function valueAt(settings: unknown, path: string): unknown {
  let at: unknown = settings;
  for (const key of path.split('.')) {
    if (at === null || typeof at !== 'object') return undefined;
    at = (at as Record<string, unknown>)[key];
  }
  return at;
}

function withKey(target: unknown, key: string, value: unknown): unknown {
  if (Array.isArray(target) && INDEX.test(key)) {
    const next: unknown[] = [...(target as unknown[])];
    next[Number(key)] = value;
    return next;
  }
  const base: Record<string, unknown> =
    target !== null && typeof target === 'object' ? { ...target } : {};
  if (value === null) return Object.fromEntries(Object.entries(base).filter(([k]) => k !== key));
  return { ...base, [key]: value };
}

/**
 * Plain settings with one dotted path set, as new objects along the path; the
 * input stays as it was. A null value removes the key, so an optional setting
 * goes back to its default. A missing object on the way starts empty.
 */
export function withValueAt<T>(settings: T, path: string, value: unknown): T {
  const keys = path.split('.');
  const set = (target: unknown, depth: number): unknown => {
    const key = keys[depth];
    if (depth === keys.length - 1) return withKey(target, key, value);
    const child =
      target !== null && typeof target === 'object'
        ? (target as Record<string, unknown>)[key]
        : undefined;
    return withKey(target, key, set(child, depth + 1));
  };
  return set(settings, 0) as T;
}

// Objects compare by their entries, not their key order; lists by their order.
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, stable(item)])
  );
}

interface Issue {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

// The longest path that a refusal may name, as the tools' data schemas take it.
const NAMED_MAX = 120;

/** How a refusal names a pocket change that rides on a design change. */
export const pocketPath = (path: string): string => `pockets.${path}`.slice(0, NAMED_MAX);

/**
 * A schema issue of a settings proposal as a refusal that the model can act
 * on: the change that it is about, and where in that change the issue is.
 */
export function issueRefusal(
  input: unknown,
  issue: Issue | undefined
): { readonly path: string | null; readonly reason: string } {
  if (issue === undefined) return { path: null, reason: 'The changes are malformed.' };
  const [list, index, ...inside] = issue.path;
  const change =
    (list === 'set' || list === 'pockets') && typeof index === 'number'
      ? (input as Record<string, readonly unknown[] | undefined>)[list]?.[index]
      : undefined;
  const named = (change as { path?: unknown } | null | undefined)?.path;
  const path =
    typeof named !== 'string' || named === ''
      ? null
      : list === 'pockets'
        ? pocketPath(named)
        : named.slice(0, NAMED_MAX);
  const where = (path === null ? issue.path : inside).map(String).join('.');
  return { path, reason: where === '' ? issue.message : `${where}: ${issue.message}` };
}

/** Whether two settings hold the same values, whatever the order of their keys. */
export const sameSettings = (a: unknown, b: unknown): boolean =>
  JSON.stringify(stable(a)) === JSON.stringify(stable(b));

/** One setting that a change set moves, as the card lists it. */
export interface SettingDiff {
  readonly path: string;
  readonly from: unknown;
  readonly to: unknown;
}
