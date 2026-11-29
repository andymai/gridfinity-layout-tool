import { BIN_PARAMS_KEYS } from '@/shared/schema/binDesignKeys';
import { proposeDesignChangesInput } from '@/agent/contract';
import type { ProposeDesignChangesData } from '@/agent/contract';
import type { SettingDiff } from './baseplateChanges';
import { pathFits, sameSettings, valueAt, withValueAt } from './settingsPatch';

type Settings = Record<string, unknown>;

/** What the bin designer itself decides about a design, given to the preparer. */
export interface DesignRules {
  /** The designer's migration, which fills and cleans settings as a load does. */
  migrate(params: Settings): Settings;
  /** The designer's own checks, as an English reason and the setting it names, or null. */
  check(params: Settings): { readonly path: string | null; readonly reason: string } | null;
  /** The settings of a new design. */
  defaults(): Settings;
  /** The design that the designer stores when it writes `patch` over `params`. */
  write(params: Settings, patch: Settings): Settings;
}

// The cutout editor owns the cutouts and their files; the grid's second pitch
// and the nozzle are not design settings.
const CUTOUT_PATHS = ['cutouts', 'lid.cutouts', 'cutoutGroupNames', 'cutoutToolSets', 'meshAssets'];
const LOCKED_PATHS = [...CUTOUT_PATHS, 'gridUnitMmY', 'nozzleSizeMm'];
const LOCKED_KEYS: ReadonlySet<string> = new Set(LOCKED_PATHS.filter((p) => !p.includes('.')));
const KEYS: ReadonlySet<string> = new Set(BIN_PARAMS_KEYS as readonly string[]);

// Compartment cells hold one entry per cell of at most a 16 x 16 grid.
const MAX_LIST_ITEMS = 400;

export type PreparedDesign =
  | {
      readonly kind: 'preview';
      readonly target: 'open' | 'new';
      readonly name: string | null;
      /** The design after the change, as the designer stores it. */
      readonly params: Settings;
      /** The settings that the designer writes, each a whole top-level value. */
      readonly patch: Settings;
      readonly changes: readonly SettingDiff[];
    }
  | { readonly kind: 'refused'; readonly data: ProposeDesignChangesData }
  | { readonly kind: 'invalid' };

const refused = (path: string | null, reason: string): PreparedDesign => ({
  kind: 'refused',
  data: { outcome: 'refused', path, reason: reason.slice(0, 400) },
});

const lockedBy = (path: string): string | undefined =>
  LOCKED_PATHS.find((locked) => path === locked || path.startsWith(`${locked}.`));

const lockedReason = (locked: string): string =>
  CUTOUT_PATHS.includes(locked)
    ? `${locked} belongs to the cutout editor, so this tool keeps it as it is.`
    : `${locked} is not a setting that this tool changes.`;

const kindOf = (value: unknown): string =>
  value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value;

/**
 * Whether `value` has the shape of `expected`: the same kind of value, and in
 * an object or a list, the same kind for each entry that both hold. Nothing
 * to compare with, or null, which removes an optional setting, passes.
 */
function sameShape(expected: unknown, value: unknown): boolean {
  if (expected === undefined || expected === null || value === null) return true;
  if (kindOf(expected) !== kindOf(value)) return false;
  if (Array.isArray(expected) && Array.isArray(value)) {
    const sample: unknown = expected[0];
    return value.every((item) => sameShape(sample, item));
  }
  if (typeof expected === 'object' && typeof value === 'object') {
    return Object.entries(value as Settings).every(([key, item]) =>
      sameShape((expected as Settings)[key], item)
    );
  }
  return true;
}

const isPlain = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// The paths, two levels deep at most, where `after` differs from `before`.
function changedPaths(before: unknown, after: unknown, prefix: string, depth: number): string[] {
  if (sameSettings(before, after)) return [];
  if (depth === 0 || !isPlain(before) || !isPlain(after)) return [prefix];
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys.flatMap((key) =>
    changedPaths(before[key], after[key], `${prefix}.${key}`, depth - 1)
  );
}

const covers = (path: string, other: string): boolean =>
  path === other || other.startsWith(`${path}.`) || path.startsWith(`${other}.`);

/**
 * Runs proposed design changes on the open design's settings, or on a new
 * design's defaults: each path must name a setting that a change may set, with
 * a value of the kind the setting holds, the designer's migration must keep
 * each value as given, and the designer's own checks must pass. The result is
 * the design as the designer would store it, with every setting that moves.
 */
export function prepareDesignChanges(
  open: Settings | null,
  input: unknown,
  rules: DesignRules
): PreparedDesign {
  const parsed = proposeDesignChangesInput.safeParse(input);
  if (!parsed.success) return { kind: 'invalid' };
  const { target, name, set } = parsed.data;
  if (target === 'new' && name === undefined) return refused(null, 'A new design needs a name.');
  const defaults = rules.migrate(rules.defaults());
  const base = target === 'new' ? defaults : open;
  if (base === null) return refused(null, 'No bin design is open in the bin designer.');
  let params = base;
  for (const change of set) {
    const key = change.path.split('.')[0];
    if (!KEYS.has(key)) return refused(change.path, `${key} is not a bin design setting.`);
    const locked = lockedBy(change.path);
    if (locked !== undefined) return refused(change.path, lockedReason(locked));
    if (!pathFits(params, change.path, MAX_LIST_ITEMS)) {
      return refused(change.path, 'The index is past the end of its list.');
    }
    const expected = valueAt(params, change.path) ?? valueAt(defaults, change.path);
    if (!sameShape(expected, change.value)) {
      return refused(
        change.path,
        `The setting takes a ${kindOf(expected)}, or values of the kinds that it holds now.`
      );
    }
    params = withValueAt(params, change.path, change.value);
  }
  let cleaned: Settings;
  try {
    cleaned = rules.migrate(params);
  } catch {
    return refused(null, 'The designer could not read these settings.');
  }
  const paths = [...new Set(set.map((change) => change.path))];
  for (const path of paths) {
    // Compared with the settings after every change, since a later change can refine an earlier one.
    const intended = valueAt(params, path);
    const kept = valueAt(cleaned, path);
    if (intended !== undefined && !sameSettings(kept, intended)) {
      return refused(
        path,
        `The designer would store ${JSON.stringify(kept ?? null)} instead, so the value is out of range or does not fit the other settings.`
      );
    }
  }
  const keys = [...new Set([...Object.keys(base), ...Object.keys(cleaned)])];
  const patch = Object.fromEntries(
    keys
      .filter((key) => !LOCKED_KEYS.has(key) && !sameSettings(base[key], cleaned[key]))
      .map((key) => [key, cleaned[key]])
  );
  const after = rules.write(base, patch);
  // A change to a whole object, such as the lid, must leave the cutouts in it as they are.
  const touched = LOCKED_PATHS.find((p) => !sameSettings(valueAt(base, p), valueAt(after, p)));
  if (touched !== undefined) return refused(touched, lockedReason(touched));
  const problem = rules.check(after);
  if (problem !== null) return refused(problem.path, problem.reason);
  // The write can move settings that no change names, such as an anchored cutout fill.
  const others = [...new Set([...Object.keys(base), ...Object.keys(after)])]
    .flatMap((key) => changedPaths(base[key], after[key], key, 1))
    .filter((path) => !paths.some((asked) => covers(asked, path)));
  const changes = [...paths, ...others]
    .map((path) => ({ path, from: valueAt(base, path), to: valueAt(after, path) }))
    .filter((diff) => !sameSettings(diff.from, diff.to));
  return { kind: 'preview', target, name: name ?? null, params: after, patch, changes };
}
