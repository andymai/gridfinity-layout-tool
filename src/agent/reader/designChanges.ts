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
}

/**
 * Settings that a design change may not set. The cutouts and their files have
 * their own editor, and the grid's second pitch and the nozzle are not stored.
 */
const LOCKED = new Set([
  'cutouts',
  'cutoutGroupNames',
  'cutoutToolSets',
  'meshAssets',
  'gridUnitMmY',
  'nozzleSizeMm',
]);
const KEYS: ReadonlySet<string> = new Set(
  (BIN_PARAMS_KEYS as readonly string[]).filter((key) => !LOCKED.has(key))
);

// Compartment cells hold one entry per cell of at most a 16 x 16 grid.
const MAX_LIST_ITEMS = 400;

export type PreparedDesign =
  | {
      readonly kind: 'preview';
      readonly target: 'open' | 'new';
      readonly name: string | null;
      readonly params: Settings;
      readonly changes: readonly SettingDiff[];
    }
  | { readonly kind: 'refused'; readonly data: ProposeDesignChangesData }
  | { readonly kind: 'invalid' };

const refused = (path: string | null, reason: string): PreparedDesign => ({
  kind: 'refused',
  data: { outcome: 'refused', path, reason: reason.slice(0, 400) },
});

/**
 * Runs proposed design changes on the open design's settings, or on a new
 * design's defaults: each path must name a setting that a change may set, the
 * designer's migration must keep each value as given, and the designer's own
 * checks must pass, so a value that the designer would refuse or change is
 * refused instead.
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
  const base = target === 'new' ? rules.migrate(rules.defaults()) : open;
  if (base === null) return refused(null, 'No bin design is open in the bin designer.');
  let params = base;
  for (const change of set) {
    const key = change.path.split('.')[0];
    if (!KEYS.has(key)) {
      return refused(
        change.path,
        LOCKED.has(key)
          ? `${key} is not a setting that this tool changes.`
          : `${key} is not a bin design setting.`
      );
    }
    if (!pathFits(params, change.path, MAX_LIST_ITEMS)) {
      return refused(change.path, 'The index is past the end of its list.');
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
  const problem = rules.check(cleaned);
  if (problem !== null) return refused(problem.path, problem.reason);
  const changes = paths
    .map((path) => ({ path, from: valueAt(base, path), to: valueAt(cleaned, path) }))
    .filter((diff) => !sameSettings(diff.from, diff.to));
  return { kind: 'preview', target, name: name ?? null, params: cleaned, changes };
}
