import {
  CUTOUT_CHANGE_LIMITS,
  NEW_RAISED_HEIGHT_MM,
  RAISED_FIELDS,
  isRaisedOption,
  limitMm,
  newRaisedShape,
  withinLimit,
} from '@/agent/contract';
import type { NewRaisedShape, RaisedField, RaisedOption } from '@/agent/contract';
import type { DesignRules } from '@/agent/changes/designChanges';
import type { SettingDiff } from '@/agent/changes/settingsPatch';
import { isOk } from '@/core/result';
import type { Result } from '@/core/result';
import type { Cutout } from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { CellMask } from '@/shared/utils/cellMask';
import { sameJson } from '@/shared/utils/stableJson';
import { refused, type PocketRow, type PreparedCutouts } from './cutoutPrepared';
import { parseReason } from './cutoutNew';
import { roundCall, roundUpdate, sidesUpdate, type RoundCall } from '@/agent/reader/cutoutSides';

type Settings = Record<string, unknown>;

export interface RaisedRules {
  lock(params: Settings): string | null;
  maxHeightMm(params: Settings): number;
  readonly maxShapes: number;
  floor(params: Settings): { readonly width: number; readonly depth: number };
  offFloor(params: Settings, shape: Cutout): boolean;
  /** Why the stored value of a topRound or a flare is past the limit of the shape as it is now. */
  limitProblem(shape: Cutout, option: RaisedOption): string | null;
  /** The copies that the shown raised shapes build, each repeat in full. */
  copies(params: Settings): number;
  readonly maxCopies: number;
  add(params: Settings, shape: NewRaisedShape, id: string): Settings;
  update(params: Settings, id: string, patch: Readonly<Partial<Cutout>>): Settings;
  option(
    params: Settings,
    id: string,
    option: RaisedOption,
    value: unknown
  ): Result<Settings, string>;
  remove(params: Settings, id: string): Settings;
}

type Changes = readonly { readonly path: string; readonly value: unknown }[];
type Step = { readonly params: Settings } | { readonly path: string; readonly reason: string };

const { POSITION_MM, SIZE_MIN_MM, SIZE_MM, DEPTH_MIN_MM, TAPER, POLYGON_SIDES } =
  CUTOUT_CHANGE_LIMITS;
const RAISED_KEYS = ['raisedShapes', 'cutoutGroupNames', 'cutoutToolSets'] as const;
const FIELDS: ReadonlySet<string> = new Set(RAISED_FIELDS);
const SIZED: ReadonlySet<string> = new Set(['rectangle', 'circle', 'slot', 'polygon', 'trapezoid']);
// A hidden shape builds nothing, so one past the floor shows only when it comes back.
const PLACE_FIELDS: ReadonlySet<string> = new Set([
  'hidden',
  'x',
  'y',
  'width',
  'depth',
  'rotation',
  'sides',
  'taper',
  'repeat',
]);
const NEW_HEAD = /^new\.[1-9][0-9]?$/;
const POCKET_HEAD = /^[A-Za-z]+\.[1-9][0-9]?$/;
const OPTION_ORDER: readonly RaisedOption[] = [
  'flareProfile',
  'flare',
  'cornerRadius',
  'topRound',
  'repeat',
];

const listOf = (params: Settings): readonly Cutout[] =>
  Array.isArray(params.raisedShapes) ? (params.raisedShapes as Cutout[]) : [];

const heightReason = (max: number): string =>
  `height is in mm above the floor top, from ${DEPTH_MIN_MM} to ${limitMm(max)} on this bin, where dividers stop.`;
// The options whose limit follows the size and the height, which a later change can move.
const BOUNDED: ReadonlySet<RaisedOption> = new Set(['topRound', 'flare']);
type Bounded = Map<string, Map<RaisedOption, string>>;

function noteBounded(bounded: Bounded, id: string, option: RaisedOption, path: string): void {
  if (!BOUNDED.has(option)) return;
  const options = bounded.get(id) ?? new Map<RaisedOption, string>();
  options.set(option, path);
  bounded.set(id, options);
}

function fieldProblem(field: RaisedField, value: unknown, maxHeight: number): string | null {
  if (field === 'hidden') return typeof value === 'boolean' ? null : 'hidden takes true or false.';
  if (typeof value !== 'number' || !Number.isFinite(value)) return `${field} takes a number.`;
  switch (field) {
    case 'x':
    case 'y':
      return Math.abs(value) <= POSITION_MM ? null : `${field} is a place in mm on the floor.`;
    case 'rotation':
      return value >= 0 && value < 360
        ? null
        : 'rotation is in degrees, clockwise, from 0 up to but not 360.';
    case 'sides':
      return Number.isInteger(value) && value >= POLYGON_SIDES.min && value <= POLYGON_SIDES.max
        ? null
        : `sides is a whole number, from ${POLYGON_SIDES.min} to ${POLYGON_SIDES.max}.`;
    case 'taper':
      return Math.abs(value) <= TAPER
        ? null
        : `taper is a fraction of the width, from ${-TAPER} to ${TAPER}.`;
    case 'height':
      return value >= DEPTH_MIN_MM && withinLimit(value, maxHeight)
        ? null
        : heightReason(maxHeight);
    case 'width':
    case 'depth':
      return value >= SIZE_MIN_MM && value <= SIZE_MM
        ? null
        : `${field} is in mm, from ${SIZE_MIN_MM} to ${SIZE_MM}.`;
  }
}

function withOptions(
  params: Settings,
  id: string,
  head: string,
  shape: NewRaisedShape,
  rules: RaisedRules,
  bounded: Bounded
): Step {
  let next = params;
  for (const option of OPTION_ORDER) {
    const value = shape[option];
    if (value === undefined) continue;
    const set = rules.option(next, id, option, value);
    if (!isOk(set)) return { path: head, reason: `${option}: ${set.error}` };
    noteBounded(bounded, id, option, head);
    next = set.value;
  }
  return { params: next };
}

function addShape(
  params: Settings,
  head: string,
  value: unknown,
  rules: RaisedRules,
  newId: () => string,
  added: Map<string, string>,
  bounded: Bounded
): Step {
  if (added.has(head)) return { path: head, reason: `${head} adds one raised shape already.` };
  const parsed = newRaisedShape.safeParse(value);
  if (!parsed.success) {
    return {
      path: head,
      reason: parseReason(parsed.error.issues.at(0), head, 'not a raised shape'),
    };
  }
  if (listOf(params).length >= rules.maxShapes) {
    return { path: head, reason: `A design holds ${rules.maxShapes} raised shapes at most.` };
  }
  const max = rules.maxHeightMm(params);
  const shape = {
    ...parsed.data,
    height: parsed.data.height ?? Math.min(NEW_RAISED_HEIGHT_MM, max),
  };
  if (!withinLimit(shape.height, max)) return { path: head, reason: heightReason(max) };
  if (shape.sides !== undefined && shape.shape !== 'polygon') {
    return { path: head, reason: 'Only a polygon takes sides.' };
  }
  if (shape.taper !== undefined && shape.shape !== 'trapezoid') {
    return { path: head, reason: 'Only a trapezoid takes a taper.' };
  }
  const id = newId();
  added.set(head, id);
  return withOptions(rules.add(params, shape, id), id, head, shape, rules, bounded);
}

function changeShape(
  params: Settings,
  path: string,
  value: unknown,
  rules: RaisedRules,
  moved: Set<string>,
  bounded: Bounded,
  call: RoundCall
): Step {
  const parts = path.split('.');
  const id = parts[0];
  const field = parts.at(1);
  if (parts.length > 2)
    return { path, reason: 'A change names one raised shape and at most one field.' };
  const shape = listOf(params).find((c) => c.id === id);
  if (shape === undefined) {
    return {
      path,
      reason: `The floor has no raised shape with the id ${JSON.stringify(id)}. read_my_cutouts lists the raised shapes apart from the pockets.`,
    };
  }
  if (field === undefined) {
    if (value !== null)
      return { path, reason: 'A raised shape id alone takes null, which removes it.' };
    moved.delete(id);
    return { params: rules.remove(params, id) };
  }
  if (isRaisedOption(field)) {
    const set = rules.option(params, id, field, value);
    if (!isOk(set)) return { path, reason: set.error };
    if (PLACE_FIELDS.has(field)) moved.add(id);
    noteBounded(bounded, id, field, path);
    return { params: set.value };
  }
  if (!FIELDS.has(field)) {
    return {
      path,
      reason: `${field} is not a field of a raised shape. Set one of ${[...RAISED_FIELDS, 'topRound', 'flare', 'flareProfile', 'cornerRadius', 'repeat'].join(', ')}.`,
    };
  }
  const named = field as RaisedField;
  if (!SIZED.has(shape.shape) && (named === 'width' || named === 'depth')) {
    return {
      path,
      reason: `A ${shape.shape} raised shape keeps its size here: move, turn, raise, hide or remove it.`,
    };
  }
  if (named === 'sides' && shape.shape !== 'polygon')
    return { path, reason: 'Only a polygon takes sides.' };
  if (named === 'taper' && shape.shape !== 'trapezoid') {
    return { path, reason: 'Only a trapezoid takes a taper.' };
  }
  const problem = fieldProblem(named, value, rules.maxHeightMm(params));
  if (problem !== null) return { path, reason: problem };
  if (PLACE_FIELDS.has(named)) moved.add(id);
  if (named === 'sides') {
    const made = sidesUpdate(shape, value as number, rules.floor(params));
    return isOk(made)
      ? { params: rules.update(params, id, made.value) }
      : { path, reason: made.error };
  }
  if (named === 'width' || named === 'depth') {
    return { params: rules.update(params, id, roundUpdate(shape, named, value as number, call)) };
  }
  const patch: Partial<Cutout> =
    named === 'height' ? { cutDepth: value as number } : { [named]: value };
  return { params: rules.update(params, id, patch) };
}

function pastFloor(params: Settings, rules: RaisedRules): string {
  const { width, depth } = rules.floor(params);
  const mm = (value: number): number => Math.round(value * 100) / 100;
  const shaped = isPartialMask((params as { cellMask?: CellMask }).cellMask)
    ? ', less the cells that its custom footprint cuts away'
    : '';
  return `The raised shape would stand past the floor, which is ${mm(width)} x ${mm(depth)} mm${shaped}. Each copy of a repeat must stand on it too. Give x and y values that keep the whole shape on it, with a smaller size when it does not fit.`;
}

/** What the call leaves wrong once every change has run: a limit, the copies or the floor. */
function finalProblem(at: {
  readonly open: Settings;
  readonly params: Settings;
  readonly raised: RaisedRules;
  readonly bounded: Bounded;
  readonly added: ReadonlyMap<string, string>;
  readonly moved: ReadonlySet<string>;
}): PreparedCutouts | null {
  const { open, params, raised, bounded, added, moved } = at;
  for (const [id, options] of bounded) {
    const shape = listOf(params).find((c) => c.id === id);
    if (shape === undefined) continue;
    for (const [option, path] of options) {
      const problem = raised.limitProblem(shape, option);
      if (problem !== null) {
        return refused(
          path,
          `${problem} A later change in the call makes the shape smaller or lower, so set ${option} after it.`
        );
      }
    }
  }
  const shown = raised.copies(params);
  if (shown > raised.maxCopies && shown > raised.copies(open)) {
    return refused(
      null,
      `These changes show ${shown} raised shape copies, each copy of a repeat too, and a design shows ${raised.maxCopies} at most. Show fewer shapes, or give fewer copies.`
    );
  }
  const heads = new Map([...added].map(([head, id]) => [id, head]));
  for (const shape of listOf(params)) {
    if (shape.hidden === true || (!heads.has(shape.id) && !moved.has(shape.id))) continue;
    if (raised.offFloor(params, shape)) {
      return refused(heads.get(shape.id) ?? shape.id, pastFloor(params, raised));
    }
  }
  return null;
}

export function prepareRaisedChanges(
  open: Settings,
  set: Changes,
  rules: { readonly raised: RaisedRules; readonly design: DesignRules; newId(): string }
): PreparedCutouts {
  const { raised } = rules;
  const lock = raised.lock(open);
  if (lock !== null) {
    return refused(
      null,
      `This bin stands no raised shapes: ${lock} read_my_design gives the style, the base and the floor pattern.`
    );
  }
  const added = new Map<string, string>();
  const moved = new Set<string>();
  const bounded: Bounded = new Map();
  const call = roundCall(listOf(open), set);
  let params = open;
  try {
    for (const change of set) {
      const head = change.path.split('.').slice(0, 2).join('.');
      let step: Step;
      if (NEW_HEAD.test(head)) {
        step =
          change.path === head
            ? addShape(params, head, change.value, raised, () => rules.newId(), added, bounded)
            : {
                path: change.path,
                reason: `Set the whole new raised shape at ${head}, as one object.`,
              };
      } else if (POCKET_HEAD.test(head)) {
        step = {
          path: change.path,
          reason: `${head.split('.')[0]} is for pockets only. Leave board out for it.`,
        };
      } else {
        step = changeShape(params, change.path, change.value, raised, moved, bounded, call);
      }
      if ('reason' in step) return refused(step.path, step.reason);
      params = step.params;
    }
  } catch {
    return refused(null, 'The cutout editor could not make these changes.');
  }
  let late: PreparedCutouts | null;
  try {
    late = finalProblem({ open, params, raised, bounded, added, moved });
  } catch {
    late = refused(null, 'The cutout editor could not check these changes.');
  }
  if (late !== null) return late;
  const patch = Object.fromEntries(
    RAISED_KEYS.filter((key) => !sameJson(open[key], params[key])).map((key) => [key, params[key]])
  );
  let after: Settings;
  let problem: ReturnType<DesignRules['check']>;
  try {
    after = rules.design.write(open, patch);
    problem = rules.design.check(after, open);
  } catch {
    return refused(null, 'The designer could not write or check these changes.');
  }
  if (problem !== null) return refused(problem.path, problem.reason);
  const before = new Map(listOf(open).map((c) => [c.id, c]));
  const written = new Map(listOf(after).map((c) => [c.id, c]));
  const rows: PocketRow[] = [
    ...[...written.values()]
      .filter((c) => !sameJson(before.get(c.id), c))
      .map((c) => ({
        kind: before.has(c.id) ? ('change' as const) : ('add' as const),
        id: c.id,
        before: before.get(c.id) ?? null,
        after: c,
      })),
    ...[...before.values()]
      .filter((c) => !written.has(c.id))
      .map((c) => ({ kind: 'remove' as const, id: c.id, before: c, after: null })),
  ];
  const changes: SettingDiff[] = rows.map((row) => ({
    path: `raisedShapes.${row.id}`,
    from: row.before,
    to: row.after,
  }));
  return { kind: 'preview', params: after, patch, rows, changes };
}
