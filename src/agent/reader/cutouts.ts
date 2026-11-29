import { CUTOUT_READER_LIMITS, GROUP_OPS, POCKET_SHAPES } from '@/agent/contract/cutoutReader';
import type { PocketSummary, ReadMyCutoutsData } from '@/agent/contract/cutoutReader';
import { DESIGN_READER_LIMITS } from '@/agent/contract/designReader';
import { expandCutoutArray, expandCutoutGroup } from '@/shared/utils/cutoutArray';
import type { OpenDesign } from './designs';

type Cutout = Parameters<typeof expandCutoutArray>[0];
type Raw = Record<string, unknown>;
type GroupOp = NonNullable<PocketSummary['groupOp']>;

const round = (value: number): number => Math.round(value * 10) / 10;

// Stored values reach the model, so each is bounded to what the read's schema takes.
const bounded = (value: unknown, min: number, max: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? round(Math.min(max, Math.max(min, value)))
    : 0;

const isShape = (value: unknown): value is PocketSummary['shape'] =>
  (POCKET_SHAPES as readonly unknown[]).includes(value);

interface Facts {
  readonly id: string;
  readonly shape: PocketSummary['shape'];
  readonly repeat: PocketSummary['repeat'];
  readonly groupOp: PocketSummary['groupOp'];
  readonly front: boolean;
}

function pocketOf(cutout: Raw, facts: Facts): PocketSummary {
  return {
    id: facts.id.slice(0, 64),
    shape: facts.shape,
    x: bounded(cutout.x, -10_000, 10_000),
    y: bounded(cutout.y, -10_000, 10_000),
    width: bounded(cutout.width, 0, 10_000),
    depth: bounded(cutout.depth, 0, 10_000),
    rotation: bounded(cutout.rotation, -360, 360),
    cutDepth: bounded(cutout.cutDepth, 0, 10_000),
    depthMode:
      cutout.depthMode === 'floor' || cutout.depthMode === 'through' ? cutout.depthMode : 'fixed',
    label:
      typeof cutout.label === 'string' ? cutout.label.slice(0, CUTOUT_READER_LIMITS.LABEL) : '',
    group: typeof cutout.groupId === 'string' ? cutout.groupId.slice(0, 64) : null,
    hidden: cutout.hidden === true,
    repeat: facts.repeat,
    groupOp: facts.groupOp,
    front: facts.front,
  };
}

const isCutout = (raw: unknown): raw is Raw =>
  raw !== null &&
  typeof raw === 'object' &&
  typeof (raw as Raw).id === 'string' &&
  isShape((raw as Raw).shape);

// The app caps the copies of a repeat, and a throw on broken data keeps the stored pocket.
function copiesOf<T>(expand: () => T[], fallback: T[]): T[] {
  try {
    return expand();
  } catch {
    return fallback;
  }
}

const opOf = (members: readonly Raw[]): GroupOp => {
  const op = members[0]?.groupOp;
  return (GROUP_OPS as readonly unknown[]).includes(op) ? (op as GroupOp) : 'union';
};

/**
 * The member that a subtract group cuts away from the rest, as the generator
 * picks it: the highest z-index, and on a tie the latest in the list.
 */
function frontOf(members: readonly Raw[]): Raw | null {
  let front: Raw | null = null;
  let frontZ = -Infinity;
  for (const member of members) {
    const z =
      typeof member.zIndex === 'number' && Number.isFinite(member.zIndex) ? member.zIndex : 0;
    if (z >= frontZ) {
      front = member;
      frontZ = z;
    }
  }
  return front;
}

/** An ungrouped cutout as its pockets: one, or each copy of its repeat. */
function loosePockets(cutout: Raw): PocketSummary[] {
  const facts = { id: cutout.id as string, shape: cutout.shape as PocketSummary['shape'] };
  const copies = cutout.array
    ? copiesOf(() => expandCutoutArray(cutout as unknown as Cutout), [cutout as unknown as Cutout])
    : [cutout as unknown as Cutout];
  return copies.map((copy, i) =>
    pocketOf(copy as unknown as Raw, {
      ...facts,
      repeat: copies.length > 1 ? { index: i + 1, of: copies.length } : null,
      groupOp: null,
      front: false,
    })
  );
}

/** A group's pockets, copy by copy, with the repeat that the worker gives the whole group. */
function groupPockets(members: readonly Raw[]): PocketSummary[] {
  // The generator leaves hidden shapes and text out of the boolean, so a
  // hidden front shape stops subtracting and the next one takes its place.
  const cuts = members.filter((m) => m.hidden !== true && m.shape !== 'text');
  const op = opOf(cuts);
  const front = op === 'subtract' && cuts.length > 1 ? frontOf(cuts) : null;
  const typed = members as unknown as Cutout[];
  const copies = copiesOf(() => expandCutoutGroup(typed), [typed]);
  return copies.flatMap((copy, i) =>
    copy.map((placed, j) =>
      pocketOf(placed as unknown as Raw, {
        id: members[j].id as string,
        shape: members[j].shape as PocketSummary['shape'],
        repeat: copies.length > 1 ? { index: i + 1, of: copies.length } : null,
        groupOp: op,
        front: members[j] === front,
      })
    )
  );
}

/** The pockets in list order, each group at the place of its first member. */
function pocketsOf(list: readonly unknown[]): PocketSummary[] {
  const cutouts = list.filter(isCutout);
  const groups = new Map<string, Raw[]>();
  for (const cutout of cutouts) {
    if (typeof cutout.groupId !== 'string') continue;
    const members = groups.get(cutout.groupId);
    if (members) members.push(cutout);
    else groups.set(cutout.groupId, [cutout]);
  }
  const done = new Set<string>();
  return cutouts.flatMap((cutout) => {
    if (typeof cutout.groupId !== 'string') return loosePockets(cutout);
    if (done.has(cutout.groupId)) return [];
    done.add(cutout.groupId);
    return groupPockets(groups.get(cutout.groupId) ?? [cutout]);
  });
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const count = (value: number): number => Math.min(value, 100_000);

const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

// Character limits cannot bound bytes: a CJK character takes three, so the
// last pockets go until the read fits, and the total still counts them all.
function withinBudget(data: ReadMyCutoutsData): ReadMyCutoutsData {
  let fitted = data;
  while (fitted.cutouts !== null && fitted.cutouts.pockets.length > 0) {
    if (bytes(fitted) <= DESIGN_READER_LIMITS.BYTES) break;
    fitted = {
      ...fitted,
      cutouts: { ...fitted.cutouts, pockets: fitted.cutouts.pockets.slice(0, -1) },
    };
  }
  return fitted;
}

/** The pockets on the floor of the design open in the bin designer, for read_my_cutouts. */
export function readCutouts(open: OpenDesign | null): ReadMyCutoutsData {
  if (open === null) return { cutouts: null, missing: 'notOpen' };
  if (open.params === undefined || open.board === undefined) {
    return { cutouts: null, missing: 'notBin' };
  }
  // The pockets of a bin that is not solid stay stored, but the print has none.
  if (!open.board.solid) return { cutouts: null, missing: 'notSolid' };
  const params = open.params as Raw;
  const pockets = pocketsOf(listOf(params.cutouts));
  const lid = params.lid !== null && typeof params.lid === 'object' ? (params.lid as Raw) : {};
  return withinBudget({
    cutouts: {
      design: open.name.slice(0, 64),
      floorMm: {
        width: bounded(open.board.width, 0, 10_000),
        depth: bounded(open.board.depth, 0, 10_000),
      },
      shapedFloor: open.board.shaped,
      total: count(pockets.length),
      pockets: pockets.slice(0, CUTOUT_READER_LIMITS.POCKETS),
      lidPockets: lid.enabled === true ? count(listOf(lid.cutouts).length) : 0,
    },
    missing: null,
  });
}
