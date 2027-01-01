import { BIN_PARAMS_KEYS } from '@/shared/schema/binDesignKeys';
import { sameJson } from '@/shared/utils/stableJson';
import { MOVED_SETTING_LIMITS, movedValue, proposeDesignChangesInput } from '@/agent/contract';
import type {
  CompartmentMerge,
  CompartmentSizesInput,
  ProposeDesignChangesData,
  RoomChange,
} from '@/agent/contract';
import { issueRefusal, pathFits, valueAt, withValueAt } from './settingsPatch';
import type { SettingDiff } from './settingsPatch';
import { withUnusedFields } from '@/agent/changes/designSummary';
import { loneClearance } from '@/agent/changes/magnetClearance';
import { withWallTaper } from '@/agent/changes/wallTaper';
import { isErr } from '@/core/result';

type Settings = Record<string, unknown>;

/**
 * An object with these keys, of which `nullable` take null (and also a plain
 * value where `orValue`), a list, or one plain value.
 */
export type SettingShape =
  | {
      readonly kind: 'object';
      readonly keys: readonly string[];
      readonly nullable: readonly string[];
      readonly orValue: boolean;
    }
  | { readonly kind: 'list' }
  | { readonly kind: 'value' };

/** The compartments that a change asks for, made after its settings. */
export interface CompartmentRequest {
  readonly sizes?: CompartmentSizesInput;
  /** Run after the sizes. */
  readonly merges?: readonly CompartmentMerge[];
  /** The lists that the change names, by path, for the compartments that it leaves. Null removes one. */
  readonly lists: ReadonlyMap<string, unknown>;
}

export interface SettingHint {
  readonly nearest: readonly string[];
  /** The keys of the object that the unknown setting is in, when none of the nearest is in it. */
  readonly keys: readonly string[];
}

/** What the bin designer itself decides about a design, given to the preparer. */
export interface DesignRules {
  migrate(params: Settings, before?: Settings): Settings;
  /**
   * The settings that follow from others as given, with no clamp: a draft's mm
   * flare and rim from its angles. A change is held to these, not to the
   * values it named. `before` holds the settings before the change.
   */
  derive?(params: Settings, before: Settings): Settings;
  /**
   * The settings after the designer's own control for a changed setting runs,
   * where that control writes more than the setting: the style picker sets
   * base.solid with the style. The migration reads those settings, so they
   * must move before it runs. `named` holds the paths that the change sets.
   */
  controls?(before: Settings, after: Settings, named: readonly string[]): Settings;
  check(
    params: Settings,
    before?: Settings
  ): { readonly path: string | null; readonly reason: string } | null;
  /** The settings of a new design. */
  defaults(): Settings;
  /**
   * The design that the designer stores when it writes `patch` over `params`.
   * `named` holds the paths that the change sets, which the write keeps as set
   * where the designer's own control for that setting would.
   */
  write(params: Settings, patch: Settings, named?: readonly string[]): Settings;
  /**
   * The limits of the numbers that size what the write builds, such as the
   * compartment grid, checked before the write runs.
   */
  limits(params: Settings): { readonly path: string; readonly reason: string } | null;
  /**
   * `params` with the compartments of the request, the rows that the card shows
   * for them, and the settings that those rows stand for.
   */
  compartments?(
    before: Settings,
    params: Settings,
    request: CompartmentRequest
  ):
    | {
        readonly ok: true;
        readonly params: Settings;
        readonly changes: readonly SettingDiff[];
        readonly covered: ReadonlySet<string>;
      }
    | { readonly ok: false; readonly path: string; readonly reason: string };
  /** What the setting at `path` holds, or null where any value may go, as in a map of colors. */
  shape(path: string): SettingShape | null;
  /** Why the setting at `path` does not take the kind of `value`, with the kinds or words that it takes, or null. */
  kindProblem(path: string, value: unknown): string | null;
  /** What to name in the refusal of an unknown setting: the settings nearest to it, and the keys of its object. */
  suggest(path: string): SettingHint;
  /** The model also has propose_changes and propose_baseplate_changes, so a refusal can name them. */
  readonly layoutTools?: boolean;
}

// The cutout editor owns the cutouts and their files; the grid's second pitch
// and the nozzle are not design settings.
const CUTOUT_PATHS = [
  'cutouts',
  'lid.cutouts',
  'raisedShapes',
  'cutoutGroupNames',
  'cutoutToolSets',
  'meshAssets',
];
// The open layout sets these, and the designer page puts the layout's value back on each write.
const LAYOUT_PATHS = ['gridUnitMm', 'heightUnitMm', 'magnetAnchor', 'base.lowProfile'];
const LOCKED_PATHS = [...CUTOUT_PATHS, ...LAYOUT_PATHS, 'gridUnitMmY', 'nozzleSizeMm'];
const LOCKED_KEYS: ReadonlySet<string> = new Set(LOCKED_PATHS.filter((p) => !p.includes('.')));
// Settings whose shape the designer panel builds: a custom footprint, floor
// inserts, and the cell layout of the compartments with what keys on it. The
// grid itself changes through compartments.cols and compartments.rows.
const PANEL_PATHS = [
  'cellMask',
  'inserts',
  'compartments.cells',
  'compartments.dividerOverrides',
  'compartments.labelPlateWidths',
  'compartments.labelIcons',
  'compartments.compartmentColors',
  'compartments.compartmentColorScopes',
];
const GRID_PATHS: ReadonlySet<string> = new Set(['compartments.cols', 'compartments.rows']);
// Lists with one entry for each compartment. Beside a new grid, they are for the new compartments.
const COMPARTMENT_LISTS: ReadonlySet<string> = new Set([
  'compartments.compartmentTexts',
  'compartments.floorRaises',
  'compartments.labelTabsOff',
]);
export const REFUSED_DESIGN_PATHS: readonly string[] = [...LOCKED_PATHS, ...PANEL_PATHS];
const KEYS: ReadonlySet<string> = new Set(BIN_PARAMS_KEYS as readonly string[]);

// Compartment cells hold one entry per cell of at most a 16 x 16 grid.
const MAX_LIST_ITEMS = 400;

export type PreparedDesign =
  | {
      readonly kind: 'preview';
      readonly target: 'open' | 'new' | 'copy';
      readonly name: string | null;
      /** The design after the change, as the designer stores it. */
      readonly params: Settings;
      /** The settings that Apply writes, each a whole top-level value as the write leaves it. */
      readonly patch: Settings;
      readonly changes: readonly SettingDiff[];
      readonly moved: readonly SettingDiff[];
      readonly more?: readonly MoreDesign[];
    }
  | { readonly kind: 'refused'; readonly data: ProposeDesignChangesData };

export interface MoreDesign {
  readonly name: string;
  readonly params: Settings;
  readonly changes: readonly SettingDiff[];
}

const REASON_MAX = 400;

const refused = (path: string | null, reason: string): PreparedDesign => ({
  kind: 'refused',
  data: { outcome: 'refused', path, reason: reason.slice(0, REASON_MAX) },
});

const under = (path: string, root: string): boolean => path === root || path.startsWith(`${root}.`);

const lockedBy = (path: string): string | undefined =>
  LOCKED_PATHS.find((locked) => under(path, locked));

/** Why the tool does not set `path`, or null when it may. */
function panelReason(path: string, rules: DesignRules): string | null {
  if (path === 'compartments') {
    return 'Set the fields of compartments one by one, such as compartments.cols and compartments.rows.';
  }
  if (under(path, 'compartments.cells') && rules.layoutTools === true) {
    return 'compartments.cells is not set directly. Set compartments.cols and compartments.rows for the grid, and give compartmentMerges to merge compartments.';
  }
  const panel = PANEL_PATHS.find((root) => under(path, root));
  return panel === undefined
    ? null
    : `${panel} is a setting that the designer panel builds, so this tool does not set it.`;
}

function lockedReason(locked: string, rules: DesignRules): string {
  if (CUTOUT_PATHS.includes(locked)) {
    return `${locked} belongs to the cutout editor, so this tool keeps it as it is.`;
  }
  if (locked === 'base.lowProfile' && rules.layoutTools === true) {
    return `${locked} follows the open layout's Low-profile base, and the designer puts the layout's value back. Set it on the layout instead: propose_changes with the op setLowProfileBase, or propose_baseplate_changes with the path lowProfileBase. It changes each bin of the layout.`;
  }
  if (LAYOUT_PATHS.includes(locked)) {
    return `${locked} follows the open layout, and the designer puts the layout's value back. Ask the reader to change it in the layout's settings.`;
  }
  return `${locked} is not a setting that this tool changes.`;
}

/** The refusal of a setting that no design has, with real ones to use instead. */
function unknownSetting(path: string, rules: DesignRules): string {
  const { nearest, keys } = rules.suggest(path);
  const near = nearest.length === 0 ? '' : ` Nearest: ${nearest.join(', ')}.`;
  const reason = `${path} is not a bin design setting.${near}`;
  if (keys.length === 0) return reason;
  const start = `${reason} ${path.slice(0, path.lastIndexOf('.'))} takes `;
  const whole = `${start}${keys.join(', ')}.`;
  if (whole.length <= REASON_MAX) return whole;
  const cut = whole.lastIndexOf(', ', REASON_MAX - 3);
  return cut > start.length ? `${whole.slice(0, cut)}, …` : reason;
}

/** The first part of `path` that holds a plain value, which nothing can go inside. */
function scalarAncestor(path: string, params: Settings, defaults: Settings): string | null {
  const parts = path.split('.');
  for (let end = 1; end < parts.length; end++) {
    const prefix = parts.slice(0, end).join('.');
    const held = valueAt(params, prefix) ?? valueAt(defaults, prefix);
    if (held !== undefined && (held === null || typeof held !== 'object')) return prefix;
  }
  return null;
}

const isPlain = (value: unknown): value is Settings =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// The paths, two levels deep at most, where `after` differs from `before`.
function changedPaths(before: unknown, after: unknown, prefix: string, depth: number): string[] {
  if (sameJson(before, after)) return [];
  if (depth === 0 || !isPlain(before) || !isPlain(after)) return [prefix];
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys.flatMap((key) =>
    changedPaths(before[key], after[key], `${prefix}.${key}`, depth - 1)
  );
}

const INDEX = /^(0|[1-9]\d*)$/;

/** Null stays at a key that its object lists as nullable, and on a list item, which other checks own. */
function nullStays(path: string, rules: DesignRules): boolean {
  const cut = path.lastIndexOf('.');
  const parent = rules.shape(cut < 0 ? '' : path.slice(0, cut));
  if (parent?.kind === 'list') return true;
  return parent?.kind === 'object' && parent.nullable.includes(path.slice(cut + 1));
}

/**
 * Why a null does not remove the setting at `path`: the designer fills it in
 * again as it reads the design, so the null would reset it. Null on an
 * optional setting removes it, and the designer leaves it out.
 */
function nullReset(path: string, rules: DesignRules, cleaned: Settings): string | null {
  if (nullStays(path, rules)) return null;
  const filled = valueAt(cleaned, path);
  if (filled === undefined) return null;
  return filled === null || typeof filled !== 'object'
    ? `${path} takes a value, not null. To go back to the value that the designer fills in, propose ${JSON.stringify(filled)}.`
    : `${path} takes a value, not null. Set the fields that you want to change instead.`;
}

/**
 * Why `path` or `value` does not fit the shape of the settings that it names:
 * a key that its object does not hold, a value of another kind, or a path
 * inside a plain value. A path goes into a list only by the index of an item
 * that `params` holds. Null removes a setting, so it fits any shape.
 */

function shapeProblem(
  path: string,
  value: unknown,
  rules: DesignRules,
  params: Settings
): string | null {
  const parts = path.split('.');
  for (let end = 1; end < parts.length; end++) {
    const at = parts.slice(0, end).join('.');
    const shape = rules.shape(at);
    const next = parts[end];
    if (shape?.kind === 'value')
      return `${at} holds a single value, so a path cannot go inside it.`;
    if (shape?.kind === 'list' && !(INDEX.test(next) && Array.isArray(valueAt(params, at)))) {
      return `${at} holds a list. Set it whole, or name an item that it holds by its index.`;
    }
    if (shape?.kind === 'object' && !shape.keys.includes(next)) {
      return unknownSetting(`${at}.${next}`, rules);
    }
  }
  const walk = (at: string, item: unknown): string | null => {
    if (item === null) return null;
    const shape = rules.shape(at);
    const plain = typeof item !== 'object';
    if (shape?.kind === 'value' && !plain)
      return `${at} holds a single value, not a list or an object.`;
    if (shape?.kind === 'list' && !Array.isArray(item)) return `${at} holds a list.`;
    if (shape?.kind === 'object' && !isPlain(item) && !(shape.orValue && plain)) {
      return `${at} holds an object of settings.`;
    }
    if (plain) return null;
    for (const [key, inner] of Object.entries(item)) {
      if (shape?.kind === 'object' && !shape.keys.includes(key)) {
        return unknownSetting(`${at}.${key}`, rules);
      }
      if (shape?.kind === 'object' && inner === null && !shape.nullable.includes(key)) {
        return `${at}.${key} takes no null.`;
      }
      const found = walk(`${at}.${key}`, inner);
      if (found !== null) return found;
    }
    return null;
  };
  return walk(path, value);
}

const covers = (path: string, other: string): boolean =>
  path === other || other.startsWith(`${path}.`) || path.startsWith(`${other}.`);

/**
 * Why the write did not keep the value at `path`. The refusal names a later
 * call only when one, made on the design after the other changes, keeps it.
 */
function overwrittenReason(
  path: string,
  intended: unknown,
  after: Settings,
  rules: DesignRules
): string {
  const written = JSON.stringify(valueAt(after, path) ?? null);
  const later = prepare(
    after,
    { summary: 'A later call', target: 'open', set: [{ path, value: intended }] },
    rules,
    false
  );
  if (later.kind === 'preview') {
    return `The designer would write ${written} here with the other changes. Make this change in a later call.`;
  }
  if (later.data.outcome === 'refused' && later.data.path === path) {
    return `The designer would write ${written} here, since it derives this setting from the others, and a later call would not keep it either. Leave it out, or change the settings that it follows.`;
  }
  const reason = later.data.outcome === 'refused' ? later.data.reason : '';
  return `The designer would write ${written} here with the other changes. A later call with only this change is refused too: ${reason}`;
}

/**
 * Runs proposed design changes on the open design's settings, or on a new
 * design's defaults: each path must name a setting that a change may set, with
 * a value of a kind that the setting takes, the designer's migration must keep
 * each value as given, and the designer's own checks must pass. The result is
 * the design as the designer would store it, with every setting that moves.
 * `sizes` are the app's own, written after the input's settings and not counted in its limit.
 */
export function prepareDesignChanges(
  open: Settings | null,
  input: unknown,
  rules: DesignRules,
  sizes: readonly RoomChange[] = []
): PreparedDesign {
  const first = prepare(open, input, rules, true, sizes);
  if (first.kind !== 'preview') return first;
  const parsed = proposeDesignChangesInput.safeParse(input);
  if (!parsed.success || parsed.data.more === undefined) return first;
  const { summary, more } = parsed.data;
  const designs: MoreDesign[] = [];
  for (const [index, design] of more.entries()) {
    const one = { summary, target: first.target, ...design };
    const prepared = prepare(open, one, rules, true);
    if (prepared.kind === 'refused') return moreRefused(index, design.set, prepared.data);
    designs.push({ name: design.name, params: prepared.params, changes: prepared.changes });
  }
  return { ...first, more: designs };
}

function moreRefused(
  index: number,
  set: readonly { readonly path: string }[],
  data: ProposeDesignChangesData
): PreparedDesign {
  if (data.outcome !== 'refused') return refused(`more.${index}`, 'The design was refused.');
  const named = data.path;
  const exact = named === null ? -1 : set.findIndex((change) => change.path === named);
  const at =
    named === null || exact >= 0 ? exact : set.findIndex((change) => covers(change.path, named));
  const where = at < 0 ? `more.${index}` : `more.${index}.set.${at}`;
  return refused(where, named === null ? data.reason : `${named}: ${data.reason}`);
}

function makeCompartments(
  rules: DesignRules,
  before: Settings,
  after: Settings,
  request: CompartmentRequest
): ReturnType<NonNullable<DesignRules['compartments']>> {
  const path = request.sizes ? 'compartmentSizes' : 'compartmentMerges';
  if (!rules.compartments) return { ok: false, path, reason: 'This design has no compartments.' };
  try {
    return rules.compartments(before, after, request);
  } catch {
    return { ok: false, path, reason: 'The designer could not make these compartments.' };
  }
}

/** The refusal of a setting other than the compartments, or null. */
function settingProblem(
  rules: DesignRules,
  params: Settings,
  before: Settings | undefined
): PreparedDesign | null {
  try {
    const problem = rules.check(params, before);
    const named = problem?.path ?? null;
    if (problem === null || named === null || under(named, 'compartments')) return null;
    return refused(named, problem.reason);
  } catch {
    return null;
  }
}

function prepare(
  open: Settings | null,
  input: unknown,
  rules: DesignRules,
  probeLater: boolean,
  sizes: readonly RoomChange[] = []
): PreparedDesign {
  const parsed = proposeDesignChangesInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    if (issue?.path[0] === 'more' && issue.path.length > 1) {
      const where = issue.path.map(String).join('.');
      return refused(issue.path.slice(0, 4).map(String).join('.'), `${where}: ${issue.message}`);
    }
    const { path, reason } = issueRefusal(input, issue);
    return refused(path, reason);
  }
  const { target, name, compartmentSizes, compartmentMerges } = parsed.data;
  const remakes = compartmentSizes !== undefined || compartmentMerges !== undefined;
  const regrids =
    remakes || (rules.compartments && parsed.data.set.some(({ path }) => GRID_PATHS.has(path)));
  // The designer cuts these lists to the compartments of the old grid, so they
  // go to the new ones, not through the write.
  const isHeld = (path: string): boolean => regrids === true && COMPARTMENT_LISTS.has(path);
  const requested = [...parsed.data.set, ...sizes];
  const set = requested.filter(({ path }) => !isHeld(path));
  const lists = new Map<string, unknown>();
  if (target !== 'open' && name === undefined) return refused(null, 'A new design needs a name.');
  const defaults = rules.migrate(rules.defaults());
  const base = target === 'new' ? defaults : open;
  if (base === null) return refused(null, 'No bin design is open in the bin designer.');
  const before = target === 'new' ? undefined : base;
  let params = base;
  for (const change of requested) {
    const key = change.path.split('.')[0];
    if (!KEYS.has(key)) return refused(change.path, unknownSetting(key, rules));
    const locked = lockedBy(change.path);
    if (locked !== undefined) return refused(change.path, lockedReason(locked, rules));
    const panel = panelReason(change.path, rules);
    if (panel !== null) return refused(change.path, panel);
    if (compartmentSizes !== undefined && GRID_PATHS.has(change.path)) {
      return refused(
        change.path,
        'compartmentSizes makes the whole grid, so leave this setting out of set.'
      );
    }
    const shape = shapeProblem(change.path, change.value, rules, params);
    if (shape !== null) return refused(change.path, shape);
    const scalar = scalarAncestor(change.path, params, defaults);
    if (scalar !== null) {
      return refused(change.path, `${scalar} holds a single value, so a path cannot go inside it.`);
    }
    if (!pathFits(params, change.path, MAX_LIST_ITEMS)) {
      return refused(change.path, 'The index is past the end of its list.');
    }
    const kind = rules.kindProblem(change.path, change.value);
    if (kind !== null) return refused(change.path, kind);
    if (isHeld(change.path)) {
      lists.set(change.path, change.value);
      continue;
    }
    const value = withUnusedFields(change.path, change.value, valueAt(params, change.path));
    params = withValueAt(params, change.path, value);
  }
  const lone = loneClearance(set, base);
  if (lone !== null) return refused(lone.path, lone.reason);
  const tapered = withWallTaper(set, base, params);
  if (isErr(tapered)) return refused(tapered.error.path, tapered.error.reason);
  params = tapered.value;
  const paths = [...new Set(set.map((change) => change.path))];
  let cleaned: Settings;
  try {
    // The intent stays the raw settings, so a named value that a control overwrites is refused.
    cleaned = rules.migrate(rules.controls?.(base, params, paths) ?? params, base);
  } catch {
    return refused(null, 'The designer could not read these settings.');
  }
  for (const change of set) {
    // Only a null that no later change replaces.
    if (change.value !== null || (valueAt(params, change.path) ?? null) !== null) continue;
    const reset = nullReset(change.path, rules, cleaned);
    if (reset !== null) return refused(change.path, reset);
  }
  const derived = rules.derive?.(params, base) ?? params;
  for (const path of paths) {
    // Compared with the settings after every change, since a later change can refine an earlier one.
    const intended = valueAt(derived, path);
    const kept = valueAt(cleaned, path);
    if (intended !== undefined && !sameJson(kept, intended)) {
      return refused(
        path,
        `The designer would store ${JSON.stringify(kept ?? null)} instead, so the value is out of range or does not fit the other settings.`
      );
    }
  }
  const keys = [...new Set([...Object.keys(base), ...Object.keys(cleaned)])];
  // A named setting goes in even at its old value, so the write can keep it as named.
  const named = new Set(paths.map((path) => path.split('.')[0]));
  const patch = Object.fromEntries(
    keys
      .filter(
        (key) => !LOCKED_KEYS.has(key) && (named.has(key) || !sameJson(base[key], cleaned[key]))
      )
      .map((key) => [key, cleaned[key]])
  );
  // A change to a whole object, such as the lid, must leave the cutouts in it as
  // they are. The write itself may still derive their depths from the height.
  const merged = { ...base, ...patch };
  const touched = LOCKED_PATHS.find((p) => !sameJson(valueAt(base, p), valueAt(merged, p)));
  if (touched !== undefined) return refused(touched, lockedReason(touched, rules));
  // The model's numbers are untrusted: a grid of a hundred million columns must never reach the write.
  const limit = rules.limits(merged);
  if (limit !== null) return refused(limit.path, limit.reason);
  let after: Settings;
  try {
    after = rules.write(base, patch, paths);
  } catch {
    return refused(null, 'The designer could not write these settings.');
  }
  for (const path of paths) {
    const intended = valueAt(derived, path);
    if (intended !== undefined && !sameJson(valueAt(after, path), intended)) {
      const reason = probeLater
        ? overwrittenReason(path, intended, after, rules)
        : 'The designer would write another value here.';
      return refused(path, reason);
    }
  }
  let made: readonly SettingDiff[] = [];
  let covered: ReadonlySet<string> = new Set();
  if (regrids) {
    const request = { sizes: compartmentSizes, merges: compartmentMerges, lists };
    const result = makeCompartments(rules, base, after, request);
    if (!result.ok) {
      // Another setting can be what leaves no room, so its own refusal goes first.
      const cause = settingProblem(rules, after, before);
      return cause ?? refused(result.path, result.reason);
    }
    const written = after;
    after = result.params;
    made = result.changes;
    covered = result.covered;
    const dropped = paths.find(
      (path) => !sameJson(valueAt(written, path), valueAt(result.params, path))
    );
    if (dropped !== undefined) {
      return refused(
        dropped,
        'This call makes new compartments, and this setting goes by the ids of the old ones. Set it in a second call, after the reader applies this one, with the new compartment ids.'
      );
    }
  }
  let problem: ReturnType<DesignRules['check']>;
  try {
    problem = (before ? null : rules.check(after)) ?? rules.check(after, base);
  } catch {
    return refused(null, 'The designer could not check these settings.');
  }
  if (problem !== null) return refused(problem.path, problem.reason);
  // The write can move settings that no change names, such as an anchored cutout fill.
  const others = [...new Set([...Object.keys(base), ...Object.keys(after)])]
    .flatMap((key) => changedPaths(base[key], after[key], key, 1))
    .filter((path) => !paths.some((asked) => covers(asked, path)) && lockedBy(path) === undefined)
    .filter((path) => !covered.has(path));
  const changes = [...paths, ...others]
    .map((path): SettingDiff => ({ path, from: valueAt(base, path), to: valueAt(after, path) }))
    .concat(made)
    .filter((diff) => !sameJson(diff.from, diff.to));
  const asked = parsed.data.set.map((change) => change.path);
  const given = new Set([
    'compartments.cells',
    ...(asked.includes('style') ? ['base.solid'] : []),
    ...(parsed.data.pack === undefined ? [] : ['width', 'depth']),
    ...(remakes ? made.map(({ path }) => path) : []),
  ]);
  const moved = changes.filter(
    ({ path }) => !given.has(path) && !asked.some((one) => covers(one, path))
  );
  // What Apply writes: each top-level setting as the write leaves it, which the
  // store's own write then keeps. The store derives the locked ones again.
  const written = Object.fromEntries(
    [...new Set([...Object.keys(base), ...Object.keys(after)])]
      .filter((key) => !LOCKED_KEYS.has(key) && !sameJson(base[key], after[key]))
      .map((key) => [key, after[key]])
  );
  return {
    kind: 'preview',
    target,
    name: name ?? null,
    params: after,
    patch: written,
    changes,
    moved,
  };
}

export function movedSettings(
  moved: readonly SettingDiff[]
): Pick<Extract<ProposeDesignChangesData, { outcome: 'applied' }>, 'alsoChanged' | 'moreChanged'> {
  if (moved.length === 0) return {};
  const more = moved.length - MOVED_SETTING_LIMITS.SETTINGS;
  const alsoChanged = moved.slice(0, MOVED_SETTING_LIMITS.SETTINGS).map((diff) => {
    const path = diff.path.slice(0, MOVED_SETTING_LIMITS.PATH);
    const from = movedValue.safeParse(diff.from);
    const to = movedValue.safeParse(diff.to);
    return from.success && to.success ? { path, from: from.data, to: to.data } : { path };
  });
  return { alsoChanged, ...(more > 0 ? { moreChanged: more } : {}) };
}
