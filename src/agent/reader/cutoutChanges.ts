import {
  CUTOUT_CHANGE_LIMITS,
  POCKET_FIELDS,
  POCKET_OPTIONS,
  SIZED_POCKET_SHAPES,
  newToolSet,
  proposeCutoutChangesInput,
} from '@/agent/contract';
import type { BinRoom, PackOption, PocketOption, RoomChange } from '@/agent/contract';
import { resolveCutoutLeanDeg, type Cutout } from '@/shared/types/bin';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import {
  arrangeProblem,
  fitAtSmallest,
  fitRoom,
  isArrangeHead,
  opChanges,
  placedProblem,
  runArrangeOp,
  type ArrangeRules,
  type ArrangeRun,
  type Replay,
} from './cutoutArrange';
import { addFingerAccess, isFingerHead, type FingerAccess } from './cutoutFinger';
import { applyFix, isFixHead, type PocketFix } from './cutoutFix';
import { isRound, roundUpdate, sidesUpdate } from '@/agent/reader/cutoutSides';
import { prepareRaisedChanges, type RaisedRules } from './raisedChanges';
import {
  refused,
  type PocketRow,
  type PreparedCutouts,
  type RefusedCutouts,
} from './cutoutPrepared';
import { isOk } from '@/core/result';
import { addNewPocket, parseReason, type Grow, type NewPocketRules } from './cutoutNew';
import {
  applySmooth,
  besideTheirPockets,
  isSmoothHead,
  smoothProblem,
  type PocketSmooth,
} from './cutoutSmooth';
import type { DesignRules } from '@/agent/changes/designChanges';
import { catalogProblem, toolSetSpecOf } from '@/agent/changes/toolSetSpec';
import { issueRefusal } from '@/agent/changes/settingsPatch';
import { sameJson } from '@/shared/utils/stableJson';
import { cutoutWorldAabb } from '@/shared/utils/cutoutLabel';

type Settings = Record<string, unknown>;
type Field = (typeof POCKET_FIELDS)[number];

/** What the cutout editor's Add a tool set would do to the design. */
export type ToolSetStep =
  | { readonly kind: 'placed'; readonly params: Settings }
  | Grow
  | { readonly kind: 'noRoom' }
  | { readonly kind: 'empty' };

/** The cutout editor's own steps on a design, given to the preparer. */
export interface CutoutRules extends ArrangeRules, NewPocketRules {
  readonly design: DesignRules;
  /** The design after the editor's update of one pocket. */
  update(params: Settings, id: string, patch: Readonly<Partial<Cutout>>): Settings;
  /** The design after the editor removes one pocket, with the groups and models that it leaves. */
  remove(params: Settings, id: string): Settings;
  /** The fix that the editor's pocket checks offer for this pocket, as its Fix button writes it. */
  fix: PocketFix;
  /** The editor's Outline cleanup of one pocket, never inward of the original. */
  smooth: PocketSmooth;
  /** The editor's Add finger access: a finger cut beside one pocket, bound to it. */
  fingerAccess: FingerAccess;
  readonly raised: RaisedRules;
  /** The design with a tool set where the editor's Add a tool set puts it, or what stops it. */
  toolSet(
    params: Settings,
    spec: ToolSetSpec,
    ids: { readonly setId: string; readonly partId: () => string }
  ): ToolSetStep;
  newSetId(): string;
}

/** The pocket changes as the card and Apply take them. */
type Step =
  | { readonly params: Settings }
  | { readonly path: string; readonly reason: string; readonly room?: readonly RoomChange[] };

// The settings that the cutout editor writes when pockets come and go.
const CUTOUT_KEYS = ['cutouts', 'cutoutGroupNames', 'cutoutToolSets', 'meshAssets'] as const;
const SIZED: ReadonlySet<string> = new Set(SIZED_POCKET_SHAPES);
const MOVE_FIELDS: ReadonlySet<Field> = new Set([
  'x',
  'y',
  'rotation',
  'label',
  'cutDepth',
  'hidden',
]);
const NEW_HEAD = /^new\.[1-9][0-9]?$/;
const TOOL_SET_HEAD = /^toolSet\.[1-9][0-9]?$/;
const FIELDS: ReadonlySet<string> = new Set(POCKET_FIELDS);
const OPTIONS: ReadonlySet<string> = new Set(POCKET_OPTIONS);

const cutoutsOf = (params: Settings): readonly Cutout[] =>
  Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];

const recipesOf = (params: Settings): Readonly<Record<string, unknown>> =>
  params.cutoutToolSets !== null && typeof params.cutoutToolSets === 'object'
    ? (params.cutoutToolSets as Record<string, unknown>)
    : {};

const find = (params: Settings, id: string): Cutout | undefined =>
  cutoutsOf(params).find((c) => c.id === id);

const { POSITION_MM, SIZE_MIN_MM, SIZE_MM, DEPTH_MIN_MM, DEPTH_MM, LABEL, TAPER, POLYGON_SIDES } =
  CUTOUT_CHANGE_LIMITS;

/** Why the value cannot go in `field`, or null when it can. */
function fieldProblem(field: Field, value: unknown): string | null {
  if (field === 'hidden') return typeof value === 'boolean' ? null : 'hidden takes true or false.';
  if (field === 'label') {
    return typeof value === 'string' && value.length <= LABEL
      ? null
      : `label takes a text of at most ${LABEL} characters.`;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return `${field} takes a number.`;
  if (field === 'x' || field === 'y') {
    return Math.abs(value) <= POSITION_MM
      ? null
      : `${field} is a place in mm, at most ${POSITION_MM} from the floor's lower-left corner either way.`;
  }
  if (field === 'rotation') {
    return value >= 0 && value < 360
      ? null
      : 'rotation is in degrees, clockwise, from 0 up to but not 360.';
  }
  if (field === 'sides') {
    return Number.isInteger(value) && value >= POLYGON_SIDES.min && value <= POLYGON_SIDES.max
      ? null
      : `sides is a whole number, from ${POLYGON_SIDES.min} to ${POLYGON_SIDES.max}.`;
  }
  if (field === 'taper') {
    return Math.abs(value) <= TAPER
      ? null
      : `taper is a fraction of the width, from ${-TAPER} to ${TAPER}.`;
  }
  const [min, max] = field === 'cutDepth' ? [DEPTH_MIN_MM, DEPTH_MM] : [SIZE_MIN_MM, SIZE_MM];
  return value >= min && value <= max ? null : `${field} is in mm, from ${min} to ${max}.`;
}

type Floor = ReturnType<CutoutRules['floor']>;

// A turn leaves float error on a pocket that sits flush with the wall.
const FLUSH_MM = 0.01;

/**
 * Each way that a pocket cannot stand, with the fields that decide it: a
 * pocket that starts off the floor, an upright one that cuts below the fill, or
 * a knife slot turned off the walls, which the editor's quarter turns prevent.
 */
const PLACE_RULES: readonly {
  readonly fields: readonly (keyof Cutout)[];
  readonly fails: (pocket: Cutout, floor: Floor) => boolean;
  readonly reason: (floor: Floor) => string;
}[] = [
  {
    fields: ['x', 'y'],
    fails: (p, floor) => {
      const { minX, minY } = p.rotation ? cutoutWorldAabb(p, 0, 0) : { minX: p.x, minY: p.y };
      return Math.min(minX, minY) < -FLUSH_MM || minX >= floor.width || minY >= floor.depth;
    },
    reason: (floor) =>
      `The pocket would start off the floor, which is ${floor.width} x ${floor.depth} mm.`,
  },
  {
    fields: ['cutDepth', 'leanDeg'],
    fails: (p, { fillMm }) => p.shape !== 'text' && !resolveCutoutLeanDeg(p) && p.cutDepth > fillMm,
    reason: ({ fillMm }) => `An upright cutDepth reaches the fill depth, ${fillMm} mm, at most.`,
  },
  {
    fields: ['rotation'],
    fails: (p) => p.shape === 'knifeSlot' && p.rotation % 90 !== 0,
    reason: () => 'A knife slot turns by quarter turns: 0, 90, 180 or 270 degrees.',
  },
];

/**
 * Why the pocket cannot stand where the change puts it, or null when it can.
 * A fault that the pocket had before stays only while the change leaves the
 * fields that decide it as they were.
 */
function placeProblem(
  pocket: Cutout,
  earlier: Cutout | undefined,
  floor: Floor,
  floorCheckedLater: boolean
): string | null {
  for (const rule of PLACE_RULES) {
    if (floorCheckedLater && rule.fields.includes('x')) continue;
    if (!rule.fails(pocket, floor)) continue;
    const kept =
      earlier !== undefined &&
      rule.fails(earlier, floor) &&
      rule.fields.every((field) => earlier[field] === pocket[field]);
    if (!kept) return rule.reason(floor);
  }
  return null;
}

/** The refusal for a set or a pocket that needs a larger bin, with the settings that make room. */
function growStep(path: string, step: Grow, what: string): Step {
  // A taller bin holds a fill kept from the floor at its height; naming the fill's top keeps
  // it under the rim, so the fill deepens with the bin, as Add a tool set does.
  const keepTop = step.height !== null && step.fillHeld;
  const room: RoomChange[] = [
    ...(step.size
      ? [
          { path: 'width' as const, value: step.size.width },
          { path: 'depth' as const, value: step.size.depth },
        ]
      : []),
    ...(step.height === null ? [] : [{ path: 'height' as const, value: step.height }]),
    ...(keepTop ? [{ path: 'cutoutConfig.topOffset' as const, value: step.topOffset }] : []),
  ];
  const size = step.size ? `${step.size.width} x ${step.size.depth} grid units` : null;
  const height = step.height === null ? null : `${step.height} height units tall`;
  const needs = [size, height].filter((part) => part !== null).join(', ');
  const mm = Number(step.topOffset.toFixed(2));
  const top = mm === 0 ? 'as high as the bin takes it' : `${mm} mm under the rim`;
  const held = keepTop
    ? ` This fill keeps its height from the floor, so the room also keeps cutoutConfig.topOffset, the fill top ${top}: the fill then deepens with the bin.`
    : '';
  return {
    path,
    reason: `${what} needs a bin ${needs}, and this tool does not resize the bin.${held}`,
    room,
  };
}

function addToolSet(
  params: Settings,
  path: string,
  head: string,
  value: unknown,
  rules: CutoutRules,
  added: Map<string, string>
): Step {
  if (path !== head) return { path, reason: `Set the whole tool set at ${head}, as one object.` };
  if (added.has(head))
    return { path, reason: `${head} already names a new tool set in these changes.` };
  const parsed = newToolSet.safeParse(value);
  if (!parsed.success)
    return {
      path,
      reason: parseReason(parsed.error.issues.at(0), 'the tool set', 'not a tool set'),
    };
  const spec = toolSetSpecOf(parsed.data);
  const problem = catalogProblem(spec);
  if (problem !== null) return { path, reason: problem };
  const setId = rules.newSetId();
  added.set(head, setId);
  const step = rules.toolSet(params, spec, { setId, partId: () => rules.newId() });
  switch (step.kind) {
    case 'placed':
      return { params: step.params };
    case 'grow':
      return growStep(path, step, 'The set');
    case 'noRoom':
      return {
        path,
        reason:
          'No bin size that the designer allows holds this set beside the other pockets. Propose fewer sizes, or make room on the floor.',
      };
    case 'empty':
      return { path, reason: 'The catalog has no outline for these sizes.' };
  }
}

function applyChange(
  params: Settings,
  path: string,
  value: unknown,
  rules: CutoutRules,
  added: Map<string, string>,
  run: ArrangeRun,
  call: { readonly round: ReadonlySet<string>; readonly paths: ReadonlySet<string> }
): Step {
  const parts = path.split('.');
  const set = parts.slice(0, 2).join('.');
  if (TOOL_SET_HEAD.test(set)) return addToolSet(params, path, set, value, rules, added);
  if (isArrangeHead(set)) return runArrangeOp(params, path, set, value, rules, run);
  if (isFixHead(set)) {
    return applyFix(params, path, set, value, rules.fix, added, run);
  }
  if (isFingerHead(set)) return addFingerAccess(params, path, set, value, rules, added);
  if (isSmoothHead(set)) {
    return applySmooth(params, path, set, value, rules.smooth, added, run);
  }
  const isNew = NEW_HEAD.test(parts.slice(0, 2).join('.'));
  const head = isNew ? parts.slice(0, 2).join('.') : parts[0];
  const field = isNew ? parts.at(2) : parts.at(1);
  if (isNew) {
    if (field !== undefined)
      return { path, reason: `Set the whole new pocket at ${head}, as one object.` };
    const placed = addNewPocket(params, head, value, rules, added);
    if (isOk(placed)) return { params: placed.value };
    return typeof placed.error === 'string'
      ? { path, reason: placed.error }
      : growStep(path, placed.error, 'The knife slot');
  }
  const id = head;
  const pocket = find(params, id);
  if (pocket === undefined)
    return { path, reason: `The floor has no pocket with the id ${JSON.stringify(head)}.` };
  if (field === undefined) {
    if (value !== null)
      return { path, reason: 'A pocket id alone takes null, which removes the pocket.' };
    run.moved.delete(id);
    run.placed.delete(id);
    return { params: rules.remove(params, id) };
  }
  if (OPTIONS.has(field)) {
    const set = rules.option(params, id, field as PocketOption, value);
    return isOk(set) ? { params: set.value } : { path, reason: set.error };
  }
  if (!FIELDS.has(field)) {
    return {
      path,
      reason: `${field} is not a field that a change sets. Set one of ${[...POCKET_FIELDS, ...POCKET_OPTIONS].join(', ')}.`,
    };
  }
  const named = field as Field;
  if (!SIZED.has(pocket.shape) && !MOVE_FIELDS.has(named)) {
    return {
      path,
      reason: `A ${pocket.shape} pocket only moves, turns, takes a depth or a label, hides, or goes, here.`,
    };
  }
  if (named === 'taper' && pocket.shape !== 'trapezoid') {
    return { path, reason: 'Only a trapezoid takes a taper.' };
  }
  if (named === 'sides' && pocket.shape !== 'polygon') {
    return { path, reason: 'Only a polygon takes sides.' };
  }
  if (pocket.shape === 'text' && named === 'cutDepth') {
    return { path, reason: 'A text caption cuts no pocket, so it has no depth.' };
  }
  const problem = fieldProblem(named, value);
  if (problem !== null) return { path, reason: problem };
  // A pocket placed by this change is checked by the single-change rules, as well as an op's.
  if (named === 'x' || named === 'y' || named === 'rotation') run.placed.add(id);
  if (named === 'sides') {
    const made = sidesUpdate(pocket, value as number, rules.floor(params));
    return isOk(made)
      ? { params: rules.update(params, id, made.value) }
      : { path, reason: made.error };
  }
  if ((named === 'width' || named === 'depth') && call.round.has(id)) {
    const names = (other: Field): boolean => call.paths.has(`${id}.${other}`);
    return {
      params: rules.update(params, id, roundUpdate(pocket, named, value as number, names)),
    };
  }
  return { params: rules.update(params, id, { [named]: value }) };
}

/**
 * Pocket changes on the floor of the open design, as the cutout editor would
 * make them, checked by the designer's own rules. Nothing here writes.
 */
type Changes = readonly { readonly path: string; readonly value: unknown }[];

type Size = { readonly width: number; readonly depth: number };

/** The op that packs every pocket after the changes of a design change. */
export const PACK_HEAD = 'fit.1';
/** The editor puts a new set beside the last one, so only the largest floor takes any set of them. */
const BENCH: Size = {
  width: CUTOUT_CHANGE_LIMITS.BIN_UNITS.max,
  depth: CUTOUT_CHANGE_LIMITS.BIN_UNITS.max,
};

/**
 * The changes run on `open` by the editor's steps, and the design as the designer writes it.
 * With a bench, the changes before the pack run on a floor of that size.
 */
function runChanges(
  open: Settings,
  set: Changes,
  rules: CutoutRules,
  bench?: Size,
  before = open
):
  | { readonly kind: 'refused'; readonly prepared: RefusedCutouts }
  | {
      readonly kind: 'ran';
      readonly after: Settings;
      readonly added: ReadonlyMap<string, string>;
      readonly run: ArrangeRun;
    } {
  const no = (prepared: RefusedCutouts) => ({ kind: 'refused' as const, prepared });
  const added = new Map<string, string>();
  const run: ArrangeRun = {
    heads: new Set(),
    moved: new Map(),
    fits: new Map(),
    fitOps: new Map(),
    placed: new Set(),
    narrow: new Map(),
    fixes: new Map(),
    smooths: new Map(),
    smoothCost: new Map(),
  };
  const call = {
    round: new Set(
      cutoutsOf(open)
        .filter(isRound)
        .map((c) => c.id)
    ),
    paths: new Set(set.map((change) => change.path)),
  };
  let params = open;
  try {
    if (bench) params = rules.design.write(open, { ...bench });
    for (const change of set) {
      if (bench && change.path === PACK_HEAD) {
        params = rules.design.write(params, { width: open.width, depth: open.depth });
      }
      const step = applyChange(params, change.path, change.value, rules, added, run, call);
      if ('reason' in step) return no(refused(step.path, step.reason, step.room));
      params = step.params;
    }
  } catch {
    return no(refused(null, 'The cutout editor could not make these changes.'));
  }
  const patch = Object.fromEntries(
    CUTOUT_KEYS.filter((key) => !sameJson(open[key], params[key])).map((key) => [key, params[key]])
  );
  let after: Settings;
  let problem: ReturnType<DesignRules['check']>;
  try {
    after = rules.design.write(open, patch);
    problem = rules.design.check(after, before);
  } catch {
    return no(refused(null, 'The designer could not write or check these changes.'));
  }
  if (problem !== null) return no(refused(problem.path, problem.reason));
  return { kind: 'ran', after, added, run };
}

/** The last fit of a call and its bin, which is the one that the room comes from. */
const lastFit = <V>(fits: ReadonlyMap<string, V>): ReadonlyMap<string, V> => {
  const last = [...fits].at(-1);
  return new Map(last ? [last] : []);
};

export function prepareCutoutChanges(
  open: Settings | null,
  input: unknown,
  rules: CutoutRules
): PreparedCutouts {
  const parsed = proposeCutoutChangesInput.safeParse(input);
  if (!parsed.success) {
    const { path, reason } = issueRefusal(input, parsed.error.issues.at(0));
    return refused(path, reason);
  }
  if (open === null) return refused(null, 'No bin design is open in the bin designer.');
  if (parsed.data.board === 'raised') return prepareRaisedChanges(open, parsed.data.set, rules);
  return prepareOn(open, parsed.data.set, rules, true);
}

/** Pocket changes that a pack of every pocket follows; `set` can be empty. */
export interface PackInput {
  readonly summary: string;
  readonly set: readonly unknown[];
}

type PackSet =
  | { readonly kind: 'set'; readonly set: Changes }
  | { readonly kind: 'refused'; readonly prepared: RefusedCutouts };

function packSet(input: PackInput): PackSet {
  if (input.set.length === 0) return { kind: 'set', set: [] };
  const parsed = proposeCutoutChangesInput.safeParse(input);
  if (parsed.success) return { kind: 'set', set: parsed.data.set };
  const { path, reason } = issueRefusal(input, parsed.error.issues.at(0));
  return { kind: 'refused', prepared: refused(path, reason) };
}

/**
 * The design with the changes made on the largest floor, and with its own size. Their places
 * mean nothing until the pack, which `preparePack` runs at the size that these pockets need.
 */
export function layOut(
  open: Settings,
  input: PackInput,
  rules: CutoutRules
): { readonly kind: 'laid'; readonly params: Settings } | RefusedCutouts {
  const changes = packSet(input);
  if (changes.kind === 'refused') return changes.prepared;
  if (changes.set.length === 0) return { kind: 'laid', params: open };
  const ran = runChanges(open, changes.set, rules, BENCH);
  return ran.kind === 'refused' ? ran.prepared : { kind: 'laid', params: ran.after };
}

/** The changes, made as `layOut` makes them, and a pack of every pocket on the floor of `open`. */
export function preparePack(
  open: Settings,
  input: PackInput,
  pack: PackOption,
  rules: CutoutRules
): PreparedCutouts {
  const changes = packSet(input);
  if (changes.kind === 'refused') return changes.prepared;
  const set = [...changes.set, { path: PACK_HEAD, value: pack }];
  return prepareOn(open, set, rules, false, BENCH);
}

/** The changes on `open`; `canReplay` lets a room be tried by preparing them again at its size. */
function prepareOn(
  open: Settings,
  set: Changes,
  rules: CutoutRules,
  canReplay: boolean,
  bench?: Size,
  beforeResize = open
): PreparedCutouts {
  const ran = runChanges(open, set, rules, bench, beforeResize);
  if (ran.kind === 'refused') return ran.prepared;
  const { after, added, run } = ran;
  const touched = new Map([...added.entries()].map(([head, id]) => [id, head]));
  for (const change of set) {
    if (!change.path.startsWith('new.')) touched.set(change.path.split('.')[0], change.path);
  }
  const floor = rules.floor(after);
  const was = new Map(cutoutsOf(open).map((c) => [c.id, c]));
  const smoothed = new Set([...run.smooths.values()].map((op) => op.id));
  for (const pocket of cutoutsOf(after)) {
    const named = touched.get(pocket.id);
    if (named === undefined) continue;
    const arranged =
      (run.moved.has(pocket.id) || smoothed.has(pocket.id)) && !run.placed.has(pocket.id);
    const earlier = was.get(pocket.id);
    const resizedRound =
      earlier !== undefined &&
      isRound(earlier) &&
      pocket.hidden !== true &&
      set.some(({ path }) => path === `${pocket.id}.width` || path === `${pocket.id}.depth`);
    const place = placeProblem(pocket, earlier, floor, arranged || resizedRound);
    if (place !== null) return refused(named, place);
  }
  // The changes again on the bin at a new size, as propose_design_changes would write it.
  const replay: Replay | null = canReplay
    ? (size) => {
        const resized = rules.design.write(open, { ...size });
        const grown = prepareOn(resized, set, rules, false, undefined, open);
        return grown.kind === 'refused'
          ? grown.data
          : { outcome: 'applied', added: 0, changed: 0, removed: 0 };
      }
    : null;
  let stands: ReturnType<typeof arrangeProblem> | null;
  try {
    stands =
      placedProblem(open, after, touched, run.moved, floor, rules, replay) ??
      (run.heads.size > 0 ? arrangeProblem(open, after, run, rules, replay) : null);
  } catch {
    return refused(null, 'The cutout editor could not check these changes.');
  }
  if (stands !== null && 'reason' in stands) {
    return refused(stands.path, stands.reason, stands.room);
  }
  const thinMm = stands?.thinMm ?? null;
  const cleanup = run.smooths.size > 0 ? smoothProblem(open, after, run.smooths, rules) : null;
  if (cleanup !== null) return refused(cleanup.path, cleanup.reason);
  const before = new Map(cutoutsOf(open).map((c) => [c.id, c]));
  const written = new Map(cutoutsOf(after).map((c) => [c.id, c]));
  const rows: PocketRow[] = [
    ...[...written.values()]
      .filter((c) => !before.has(c.id) || !sameJson(before.get(c.id), c))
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
  const stored = Object.fromEntries(
    CUTOUT_KEYS.filter((key) => !sameJson(open[key], after[key])).map((key) => [key, after[key]])
  );
  // A new set's recipe goes with its parts, so the card names the set once.
  const recipesBefore = recipesOf(open);
  const recipes = Object.entries(recipesOf(after))
    .filter(([id]) => !Object.hasOwn(recipesBefore, id))
    .map(([id, spec]) => ({ path: `cutoutToolSets.${id}`, from: null, to: spec }));
  let room: BinRoom | undefined;
  try {
    room = fitRoom(after, run.fits, rules);
  } catch {
    room = undefined;
  }
  let smallest: boolean;
  try {
    smallest = room === undefined && fitAtSmallest(after, run.fitOps, rules);
  } catch {
    smallest = false;
  }
  const changes = [
    // The card names the smallest bin only where Apply names it too: on the last fit.
    ...opChanges(set, room ? lastFit(run.fits) : new Map()),
    ...[...run.fixes].map(([head, fix]) => ({
      path: head,
      from: null,
      to: { kind: 'applyFix', fix },
    })),
    ...besideTheirPockets(
      run.smooths,
      rows.map((row) => ({ path: `cutouts.${row.id}`, from: row.before, to: row.after }))
    ),
    ...recipes,
  ];
  return {
    kind: 'preview',
    params: after,
    patch: stored,
    rows,
    changes,
    ...(room ? { room } : {}),
    ...(smallest ? { smallest: true as const } : {}),
    ...(thinMm === null ? {} : { thinMm }),
  };
}
