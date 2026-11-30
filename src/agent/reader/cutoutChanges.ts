import {
  CUTOUT_CHANGE_LIMITS,
  POCKET_FIELDS,
  SIZED_POCKET_SHAPES,
  newPocket,
  proposeCutoutChangesInput,
} from '@/agent/contract';
import type { NewPocket, ProposeCutoutChangesData } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';
import type { SettingDiff } from './baseplateChanges';
import type { DesignRules } from './designChanges';
import { issueRefusal, sameSettings } from './settingsPatch';

type Settings = Record<string, unknown>;
type Field = (typeof POCKET_FIELDS)[number];

/** The cutout editor's own steps on a design, given to the preparer. */
export interface CutoutRules {
  readonly design: DesignRules;
  /** The design with a new pocket on top of the others, as the editor places one. */
  add(params: Settings, pocket: NewPocket, id: string): Settings;
  /** The design after the editor's update of one pocket. */
  update(params: Settings, id: string, patch: Readonly<Partial<Cutout>>): Settings;
  /** The design after the editor removes one pocket, with the groups and models that it leaves. */
  remove(params: Settings, id: string): Settings;
  newId(): string;
  /** The floor inside the walls and the fill above it, in mm. */
  floor(params: Settings): {
    readonly width: number;
    readonly depth: number;
    readonly fillMm: number;
  };
}

/** The pocket changes as the card and Apply take them. */
export interface PocketRow {
  readonly kind: 'add' | 'change' | 'remove';
  /** The stored id; for an added pocket, the id that Apply gives it. */
  readonly id: string;
  readonly before: Cutout | null;
  readonly after: Cutout | null;
}

export type PreparedCutouts =
  | {
      readonly kind: 'preview';
      readonly params: Settings;
      /** What Apply writes: each top-level setting that the change moves. */
      readonly patch: Settings;
      readonly rows: readonly PocketRow[];
      readonly changes: readonly SettingDiff[];
    }
  | { readonly kind: 'refused'; readonly data: ProposeCutoutChangesData };

const refused = (path: string | null, reason: string): PreparedCutouts => ({
  kind: 'refused',
  data: { outcome: 'refused', path, reason },
});

// The settings that the cutout editor writes when pockets come and go.
const CUTOUT_KEYS = ['cutouts', 'cutoutGroupNames', 'cutoutToolSets', 'meshAssets'] as const;
const SIZED: ReadonlySet<string> = new Set(SIZED_POCKET_SHAPES);
const MOVE_FIELDS: ReadonlySet<Field> = new Set(['x', 'y', 'rotation', 'label', 'cutDepth']);
const NEW_HEAD = /^new\.[1-9][0-9]?$/;
const FIELDS: ReadonlySet<string> = new Set(POCKET_FIELDS);

const cutoutsOf = (params: Settings): readonly Cutout[] =>
  Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];

const find = (params: Settings, id: string): Cutout | undefined =>
  cutoutsOf(params).find((c) => c.id === id);

const { POSITION_MM, SIZE_MIN_MM, SIZE_MM, DEPTH_MIN_MM, DEPTH_MM, LABEL } = CUTOUT_CHANGE_LIMITS;

/** Why the value cannot go in `field`, or null when it can. */
function fieldProblem(field: Field, value: unknown): string | null {
  if (field === 'label') {
    return typeof value === 'string' && value.length <= LABEL
      ? null
      : `label takes a text of at most ${LABEL} characters.`;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return `${field} takes a number.`;
  if (field === 'x' || field === 'y') {
    return value >= 0 && value <= POSITION_MM
      ? null
      : `${field} is a place in mm, at most ${POSITION_MM} from the floor's lower-left corner.`;
  }
  if (field === 'rotation') {
    return value >= 0 && value < 360
      ? null
      : 'rotation is in degrees, clockwise, from 0 up to but not 360.';
  }
  const [min, max] = field === 'cutDepth' ? [DEPTH_MIN_MM, DEPTH_MM] : [SIZE_MIN_MM, SIZE_MM];
  return value >= min && value <= max ? null : `${field} is in mm, from ${min} to ${max}.`;
}

type Floor = ReturnType<CutoutRules['floor']>;

/**
 * Each way that a pocket cannot stand, with the fields that decide it: a
 * pocket that starts off the floor, cuts below the fill, or turns a knife slot
 * off the walls, which the editor's quarter turns keep it from.
 */
const PLACE_RULES: readonly {
  readonly fields: readonly (keyof Cutout)[];
  readonly fails: (pocket: Cutout, floor: Floor) => boolean;
  readonly reason: (floor: Floor) => string;
}[] = [
  {
    fields: ['x', 'y'],
    fails: (p, floor) => p.x < 0 || p.y < 0 || p.x >= floor.width || p.y >= floor.depth,
    reason: (floor) =>
      `The pocket would start off the floor, which is ${floor.width} x ${floor.depth} mm.`,
  },
  {
    fields: ['cutDepth'],
    fails: (p, floor) => p.shape !== 'text' && p.cutDepth > floor.fillMm,
    reason: (floor) => `cutDepth goes down to the fill depth, ${floor.fillMm} mm, at most.`,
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
function placeProblem(pocket: Cutout, earlier: Cutout | undefined, floor: Floor): string | null {
  for (const rule of PLACE_RULES) {
    if (!rule.fails(pocket, floor)) continue;
    const kept =
      earlier !== undefined &&
      rule.fails(earlier, floor) &&
      rule.fields.every((field) => earlier[field] === pocket[field]);
    if (!kept) return rule.reason(floor);
  }
  return null;
}

function applyChange(
  params: Settings,
  path: string,
  value: unknown,
  rules: CutoutRules,
  added: Map<string, string>
): { readonly params: Settings } | { readonly path: string; readonly reason: string } {
  const parts = path.split('.');
  const isNew = NEW_HEAD.test(parts.slice(0, 2).join('.'));
  const head = isNew ? parts.slice(0, 2).join('.') : parts[0];
  const field = isNew ? parts.at(2) : parts.at(1);
  if (isNew) {
    if (field !== undefined)
      return { path, reason: `Set the whole new pocket at ${head}, as one object.` };
    if (added.has(head))
      return { path, reason: `${head} already names a new pocket in these changes.` };
    const pocket = newPocket.safeParse(value);
    if (!pocket.success) {
      const issue = pocket.error.issues.at(0);
      return {
        path,
        reason: `${issue?.path.join('.') ?? 'the pocket'}: ${issue?.message ?? 'not a pocket'}`,
      };
    }
    const id = rules.newId();
    added.set(head, id);
    return { params: rules.add(params, pocket.data, id) };
  }
  const id = head;
  const pocket = find(params, id);
  if (pocket === undefined)
    return { path, reason: `The floor has no pocket with the id ${JSON.stringify(head)}.` };
  if (field === undefined) {
    if (value !== null)
      return { path, reason: 'A pocket id alone takes null, which removes the pocket.' };
    return { params: rules.remove(params, id) };
  }
  if (!FIELDS.has(field)) {
    return {
      path,
      reason: `${field} is not a field that a change sets. Set one of ${POCKET_FIELDS.join(', ')}.`,
    };
  }
  const named = field as Field;
  if (!SIZED.has(pocket.shape) && !MOVE_FIELDS.has(named)) {
    return {
      path,
      reason: `A ${pocket.shape} pocket only moves, turns, takes a depth or a label, or goes, here.`,
    };
  }
  if (pocket.shape === 'text' && named === 'cutDepth') {
    return { path, reason: 'A text caption cuts no pocket, so it has no depth.' };
  }
  const problem = fieldProblem(named, value);
  if (problem !== null) return { path, reason: problem };
  return { params: rules.update(params, id, { [named]: value }) };
}

/**
 * Pocket changes on the floor of the open design, as the cutout editor would
 * make them, checked by the designer's own rules. Nothing here writes.
 */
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
  const added = new Map<string, string>();
  let params = open;
  try {
    for (const change of parsed.data.set) {
      const step = applyChange(params, change.path, change.value, rules, added);
      if ('reason' in step) return refused(step.path, step.reason);
      params = step.params;
    }
  } catch {
    return refused(null, 'The cutout editor could not make these changes.');
  }
  const patch = Object.fromEntries(
    CUTOUT_KEYS.filter((key) => !sameSettings(open[key], params[key])).map((key) => [
      key,
      params[key],
    ])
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
  const touched = new Map([...added.entries()].map(([head, id]) => [id, head]));
  for (const change of parsed.data.set) {
    if (!change.path.startsWith('new.')) touched.set(change.path.split('.')[0], change.path);
  }
  const floor = rules.floor(after);
  const was = new Map(cutoutsOf(open).map((c) => [c.id, c]));
  for (const pocket of cutoutsOf(after)) {
    const named = touched.get(pocket.id);
    if (named === undefined) continue;
    const place = placeProblem(pocket, was.get(pocket.id), floor);
    if (place !== null) return refused(named, place);
  }
  const before = new Map(cutoutsOf(open).map((c) => [c.id, c]));
  const written = new Map(cutoutsOf(after).map((c) => [c.id, c]));
  const rows: PocketRow[] = [
    ...[...written.values()]
      .filter((c) => !before.has(c.id) || !sameSettings(before.get(c.id), c))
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
    CUTOUT_KEYS.filter((key) => !sameSettings(open[key], after[key])).map((key) => [
      key,
      after[key],
    ])
  );
  const changes = rows.map((row) => ({
    path: `cutouts.${row.id}`,
    from: row.before,
    to: row.after,
  }));
  return { kind: 'preview', params: after, patch: stored, rows, changes };
}
