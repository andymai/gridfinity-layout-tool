import {
  CUTOUT_CHANGE_LIMITS,
  NEW_RAISED_HEIGHT_MM,
  RAISED_FIELDS,
  isRaisedOption,
  newRaisedShape,
} from '@/agent/contract';
import type { NewRaisedShape, RaisedField, RaisedOption } from '@/agent/contract';
import type { DesignRules } from '@/agent/changes/designChanges';
import type { SettingDiff } from '@/agent/changes/settingsPatch';
import { isOk } from '@/core/result';
import type { Result } from '@/core/result';
import type { Cutout } from '@/shared/types/bin';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { cutoutWorldAabb } from '@/shared/utils/cutoutLabel';
import { sameJson } from '@/shared/utils/stableJson';
import type { PocketRow, PreparedCutouts } from './cutoutChanges';
import { parseReason } from './cutoutNew';
import { sidesUpdate } from './cutoutSides';

type Settings = Record<string, unknown>;

/** The cutout editor's own steps on the raised board, given to the preparer. */
export interface RaisedRules {
  /** Why the bin stands no raised shapes, as the panel's lock words it, or null when it does. */
  lock(params: Settings): string | null;
  /** The tallest that a raised shape stands on this bin, in mm. */
  maxHeightMm(params: Settings): number;
  /** The most raised shapes that a design stores. */
  readonly maxShapes: number;
  floor(params: Settings): { readonly width: number; readonly depth: number };
  /** The design with the shape that a click on the raised board places, with its fields. */
  add(params: Settings, shape: NewRaisedShape, id: string): Settings;
  update(params: Settings, id: string, patch: Readonly<Partial<Cutout>>): Settings;
  /** The update that the inspector's control for the option writes, or why it cannot. */
  option(
    params: Settings,
    id: string,
    option: RaisedOption,
    value: unknown
  ): Result<Settings, string>;
  /** The design after the editor removes one raised shape, with the groups that it leaves. */
  remove(params: Settings, id: string): Settings;
}

type Changes = readonly { readonly path: string; readonly value: unknown }[];
type Step = { readonly params: Settings } | { readonly path: string; readonly reason: string };

const { POSITION_MM, SIZE_MIN_MM, SIZE_MM, DEPTH_MIN_MM, TAPER, POLYGON_SIDES } =
  CUTOUT_CHANGE_LIMITS;
// The settings that the cutout editor writes when raised shapes come and go.
const RAISED_KEYS = ['raisedShapes', 'cutoutGroupNames', 'cutoutToolSets'] as const;
const FIELDS: ReadonlySet<string> = new Set(RAISED_FIELDS);
const SIZED: ReadonlySet<string> = new Set(['rectangle', 'circle', 'slot', 'polygon', 'trapezoid']);
const PLACE_FIELDS: ReadonlySet<string> = new Set([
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
// A turn leaves float error on a shape that sits flush with the wall.
const FLUSH_MM = 0.01;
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
  `height is in mm above the floor top, from ${DEPTH_MIN_MM} to ${Math.round(max * 100) / 100} on this bin, where dividers stop.`;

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
      return value >= DEPTH_MIN_MM && value <= maxHeight ? null : heightReason(maxHeight);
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
  rules: RaisedRules
): Step {
  let next = params;
  for (const option of OPTION_ORDER) {
    const value = shape[option];
    if (value === undefined) continue;
    const set = rules.option(next, id, option, value);
    if (!isOk(set)) return { path: head, reason: `${option}: ${set.error}` };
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
  added: Map<string, string>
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
  if (shape.height > max) return { path: head, reason: heightReason(max) };
  if (shape.sides !== undefined && shape.shape !== 'polygon') {
    return { path: head, reason: 'Only a polygon takes sides.' };
  }
  if (shape.taper !== undefined && shape.shape !== 'trapezoid') {
    return { path: head, reason: 'Only a trapezoid takes a taper.' };
  }
  const id = newId();
  added.set(head, id);
  return withOptions(rules.add(params, shape, id), id, head, shape, rules);
}

function changeShape(
  params: Settings,
  path: string,
  value: unknown,
  rules: RaisedRules,
  moved: Set<string>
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
  const patch: Partial<Cutout> =
    named === 'height' ? { cutDepth: value as number } : { [named]: value };
  return { params: rules.update(params, id, patch) };
}

/** Why a copy of the shape stands past the floor, or null when each one stands on it. */
function offFloor(
  shape: Cutout,
  floor: { readonly width: number; readonly depth: number }
): string | null {
  let copies: readonly Cutout[];
  try {
    copies = expandCutoutArray(shape);
  } catch {
    copies = [shape];
  }
  for (const copy of copies) {
    const box = cutoutWorldAabb(copy, 0, 0);
    if (
      box.minX < -FLUSH_MM ||
      box.minY < -FLUSH_MM ||
      box.maxX > floor.width + FLUSH_MM ||
      box.maxY > floor.depth + FLUSH_MM
    ) {
      return `The raised shape would stand past the floor, which is ${floor.width} x ${floor.depth} mm. Its box must stay inside it, each copy of a repeat too.`;
    }
  }
  return null;
}

const refused = (path: string | null, reason: string): PreparedCutouts => ({
  kind: 'refused',
  data: { outcome: 'refused', path, reason: reason.slice(0, 400) },
});

/**
 * Raised shape changes on the floor of the open design, as the cutout editor
 * makes them on its raised board, checked by the designer's own rules.
 */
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
      `This bin stands no raised shapes: ${lock} read_my_design names the lock.`
    );
  }
  const added = new Map<string, string>();
  const moved = new Set<string>();
  let params = open;
  try {
    for (const change of set) {
      const head = change.path.split('.').slice(0, 2).join('.');
      let step: Step;
      if (NEW_HEAD.test(head)) {
        step =
          change.path === head
            ? addShape(params, head, change.value, raised, () => rules.newId(), added)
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
        step = changeShape(params, change.path, change.value, raised, moved);
      }
      if ('reason' in step) return refused(step.path, step.reason);
      params = step.params;
    }
  } catch {
    return refused(null, 'The cutout editor could not make these changes.');
  }
  const floor = raised.floor(params);
  const heads = new Map([...added].map(([head, id]) => [id, head]));
  for (const shape of listOf(params)) {
    if (!heads.has(shape.id) && !moved.has(shape.id)) continue;
    const problem = offFloor(shape, floor);
    if (problem !== null) return refused(heads.get(shape.id) ?? shape.id, problem);
  }
  const patch = Object.fromEntries(
    RAISED_KEYS.filter((key) => !sameJson(open[key], params[key])).map((key) => [key, params[key]])
  );
  let after: Settings;
  let problem: ReturnType<DesignRules['check']>;
  try {
    after = rules.design.write(open, patch);
    problem = rules.design.check(after);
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
