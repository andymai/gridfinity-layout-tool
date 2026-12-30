import { ARRANGE_OPS, CUTOUT_CHANGE_LIMITS, arrangeOps } from '@/agent/contract';
import type {
  ArrangeOp,
  ArrangeOpKind,
  BinRoom,
  ProposeCutoutChangesData,
  RoomChange,
  SmoothOp,
} from '@/agent/contract';
import type { Cutout, PathPoint } from '@/shared/types/bin';
import type { DesignRules } from '@/agent/changes/designChanges';
import { sameJson } from '@/shared/utils/stableJson';

type Settings = Record<string, unknown>;

/** A pocket check that the place of the pockets decides. */
export interface PlaceIssue {
  /**
   * overlap: the drawn outlines meet, which the other checks leave alone.
   * near: a cut comes close to a group whose boolean cut the checks cannot measure.
   * edge: on a custom footprint, a cut comes close to the floor's edge, where the checks measure no wall.
   */
  readonly kind: 'merge' | 'wall' | 'thin' | 'overlap' | 'near' | 'edge';
  readonly ids: readonly string[];
  /** The copies of a repeat that meet, so one pair of copies cannot stand in for another. */
  readonly copies?: string;
  /** Plastic left between the cuts, or in the wall, in mm: zero or less once they meet. */
  readonly mm: number;
}

type Size = { readonly width: number; readonly depth: number };

/** The cutout editor's arrange tools and the checks of their result, given to the preparer. */
export interface ArrangeRules {
  /** The design after one of the editor's arrange tools, on whole groups. */
  arrange(params: Settings, op: ArrangeOp): Settings;
  /**
   * The smallest bin that the editor's packing holds every pocket in, or null
   * for a bin that cannot change size, such as one with a custom footprint.
   */
  smallestBin(params: Settings, op: Extract<ArrangeOp, { kind: 'fit' }>): Size | null;
  /** Bin sizes up to this one that the packing holds every pocket in: `count` at most, smallest first. */
  packSizes(
    params: Settings,
    op: Extract<ArrangeOp, { kind: 'fit' }>,
    count: number
  ): readonly Size[];
  /** The side of the square floor that a pack needs at least, from what the pockets take up. */
  packSide(params: Settings): number;
  /** The pockets that an op on these ids takes: each one, with the rest of its group. */
  members(params: Settings, ids: readonly string[]): readonly Cutout[];
  /** How many units an op on these ids moves as one: a group counts once. */
  units(params: Settings, ids: readonly string[]): number;
  /**
   * The pockets past the floor, and the size of the editor's Grow bin to fit
   * that holds their span. `grows` is false for a bin that cannot grow, such
   * as one with a custom footprint.
   */
  offFloor(params: Settings): {
    readonly ids: readonly string[];
    readonly room: Size | null;
    readonly grows: boolean;
    /** The floor holds the pockets' span as it is, so they only need to move. */
    readonly fits: boolean;
    /** The pockets past the floor that the floor holds at another place, each with its copies. */
    readonly movable: readonly string[];
  };
  /**
   * The editor's pocket checks that the place of the pockets decides, with
   * overlaps of drawn outlines as merges, and a boolean group's box as near.
   */
  issues(params: Settings): readonly PlaceIssue[];
  /**
   * The nozzle in the reader's print settings, in mm, or null where no card
   * shows the reader thin plastic: there an arrange gap keeps the plastic that prints well.
   */
  nozzleMm(): number | null;
}

type Refusal = {
  readonly path: string;
  readonly reason: string;
  readonly room?: readonly RoomChange[];
};
type Step = { readonly params: Settings } | Refusal;

export const SEPARATE_CALLS = 'Run cleanups and arrange ops in separate calls.';

const OP_HEAD = new RegExp(`^(${ARRANGE_OPS.join('|')})\\.[1-9][0-9]?$`);

export const isArrangeHead = (head: string): boolean => OP_HEAD.test(head);

const cutoutsOf = (params: Settings): readonly Cutout[] =>
  Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];

// A flip can change the outline of a path pocket and leave its box in place.
const placeOf = (c: Cutout): string =>
  `${c.x},${c.y},${c.rotation}${c.path ? JSON.stringify(c.path) : ''}`;
// The names of a repeat's copies move no copy.
const repeatOf = ({ array }: Cutout): string =>
  array === undefined ? '' : JSON.stringify({ ...array, labels: undefined });
// A shown pocket cuts again, so a Show is a new place to check, as a move is.
const footprintOf = (c: Cutout): string =>
  `${placeOf(c)},${c.width},${c.depth},${repeatOf(c)},${c.hidden === true}`;

/** The moved pockets that end in another place, size, repeat or cut than they had, by the op that moved them. */
function changedBy(
  open: Settings,
  after: Settings,
  moved: ReadonlyMap<string, string>
): ReadonlyMap<string, string> {
  const was = new Map(cutoutsOf(open).map((c) => [c.id, footprintOf(c)]));
  const now = new Map(cutoutsOf(after).map((c) => [c.id, footprintOf(c)]));
  return new Map([...moved].filter(([id]) => now.has(id) && now.get(id) !== was.get(id)));
}

// The units each tool needs to do anything, as the editor's own routines count them.
const MIN_UNITS: Readonly<Partial<Record<ArrangeOpKind, number>>> = { align: 2, distribute: 3 };

/** The ops of one call: the pockets that each one moves, by the op's path. */
export interface ArrangeRun {
  readonly heads: Set<string>;
  readonly moved: Map<string, string>;
  /** The smallest bin of each fit op, by its path. */
  readonly fits: Map<string, Size>;
  readonly fitOps: Map<string, Extract<ArrangeOp, { kind: 'fit' }>>;
  /** Moved pockets whose place a later single change set, which its own rules check too. */
  readonly placed: Set<string>;
  /**
   * The plastic of each check that an arrange op with a gap under the plastic
   * that prints well made, by check: it stands while no later change thins it.
   */
  readonly narrow: Map<string, number>;
  /** The editor's fixes that the changes apply, by path, for the card. */
  readonly fixes: Map<string, PocketFixKind>;
  /** The Outline cleanups that the changes run, by path, for the card. */
  readonly smooths: Map<string, SmoothOp>;
  /** What each cleanup cost, as its pocket stood, by path. */
  readonly smoothCost: Map<string, number>;
}

/** The fixes that the editor's pocket checks offer. */
export type PocketFixKind = 'floor' | 'island';

const key = (issue: PlaceIssue): string =>
  `${issue.kind}:${[...issue.ids].sort().join(',')}:${issue.copies ?? ''}`;

const NO_FLIP: Readonly<Partial<Record<Cutout['shape'], string>>> = {
  knifeSlot:
    'A knife slot takes no flip. Set its rotation, or remove it and add one with another handleSide.',
  text: 'Text takes no flip, since it would read backwards. Set its rotation to turn it.',
  mesh: 'A pocket from an imported mesh takes no flip, only a rotation. To mirror it, the reader mirrors the file and imports it again.',
};

/** Whether half a turn leaves the pocket as it is, with no part that belongs to one side. */
function turnsOntoItself(c: Cutout): boolean {
  const even =
    c.shape === 'rectangle' ||
    c.shape === 'circle' ||
    c.shape === 'slot' ||
    (c.shape === 'polygon' && (c.sides ?? 1) % 2 === 0);
  const sided = [
    c.split,
    c.finger,
    c.openSides,
    c.scoopEdges,
    c.scoopRadiusW,
    c.scoopRadiusD,
    c.leanDeg,
  ];
  return even && sided.every((part) => part === undefined || part === 0);
}

const micrometres = (mm: number): number => Math.round(mm * 1000) + 0;

/** The edges of an outline, the same for any first point and either direction. */
function edgesOf(ring: readonly PathPoint[]): readonly string[] {
  const end = (p: PathPoint, handle: PathPoint['handleIn']): string =>
    [p.x, p.y, handle?.dx ?? 0, handle?.dy ?? 0].map(micrometres).join(',');
  return ring
    .map((p, i) => {
      const next = ring[(i + 1) % ring.length];
      return [end(p, p.handleOut), end(next, next.handleIn)].sort().join(' ');
    })
    .sort();
}

/** The cut that each pocket makes, the same for two turns that give the same shape. */
const cutsOf = (cutouts: readonly Cutout[]): unknown =>
  cutouts.map((c) => ({
    ...c,
    x: micrometres(c.x),
    y: micrometres(c.y),
    path: c.path && edgesOf(c.path),
    holes: c.holes?.map(edgesOf),
    rotation: turnsOntoItself(c) ? c.rotation % 180 : c.rotation,
  }));

/** Why the editor's Flip cannot run on these pockets, or null when it can. */
function flipProblem(targets: readonly Cutout[]): string | null {
  const locked = targets.find((c) => c.locked);
  if (locked !== undefined) {
    return `Pocket ${JSON.stringify(locked.id)} is locked, so it takes no flip. The reader unlocks it in the cutout editor first.`;
  }
  const repeat = targets.find((c) => c.array !== undefined && c.array.mode !== 'grid');
  if (repeat !== undefined) {
    return `Pocket ${JSON.stringify(repeat.id)} is a ${repeat.array?.mode} repeat, and a flip does not mirror where its copies stand. The reader clicks Flatten to cutouts in the cutout editor first.`;
  }
  return targets.flatMap((c) => NO_FLIP[c.shape] ?? []).at(0) ?? null;
}

/**
 * One arrange op, run on the design. The run gains each pocket that the op
 * moves, under the op's path, so the checks after the changes name the op.
 */
export function runArrangeOp(
  params: Settings,
  path: string,
  head: string,
  value: unknown,
  rules: ArrangeRules,
  run: ArrangeRun
): Step {
  if (path !== head) return { path, reason: `Set the whole op at ${head}, as one object.` };
  if (run.heads.has(head)) return { path, reason: `${head} already names an op in these changes.` };
  // A room is tried by running the changes again at each size, cleanups and all.
  if (run.smooths.size > 0) return { path, reason: SEPARATE_CALLS };
  const kind = head.split('.')[0] as ArrangeOpKind;
  const parsed = arrangeOps[kind].safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    return {
      path,
      reason: `${issue?.path.join('.') || 'the op'}: ${issue?.message ?? 'not an op'}`,
    };
  }
  // A read lists each repeat under one id, so the same id can come twice.
  const listed = 'ids' in parsed.data ? parsed.data.ids : undefined;
  const ids = listed ? [...new Set(listed)] : undefined;
  const op = { ...parsed.data, kind, ...(ids ? { ids } : {}) } as ArrangeOp;
  const list = cutoutsOf(params);
  const known = new Set(list.map((c) => c.id));
  const missing = ids?.find((id) => !known.has(id));
  if (missing !== undefined) {
    return { path, reason: `The floor has no pocket with the id ${JSON.stringify(missing)}.` };
  }
  const least = MIN_UNITS[kind];
  if (least !== undefined && ids !== undefined && rules.units(params, ids) < least) {
    return {
      path,
      reason: `${kind} needs ${least} or more pockets or groups, and a group counts as one. These ids name fewer.`,
    };
  }
  if (op.kind === 'fit') {
    const smallest = rules.smallestBin(params, op);
    if (smallest === null) {
      return {
        path,
        reason:
          'This bin has a custom footprint, which this tool does not size. Use arrange.<n> to pack the pockets on it.',
      };
    }
    run.fits.set(head, smallest);
    run.fitOps.set(head, op);
  }
  if (op.kind === 'flip') {
    const problem = flipProblem(rules.members(params, op.ids));
    if (problem !== null) return { path, reason: problem };
  }
  const narrow = op.kind === 'arrange' && (op.gap ?? Infinity) < CUTOUT_CHANGE_LIMITS.WALL_MIN_MM;
  const next = rules.arrange(params, op);
  if (op.kind === 'flip' && sameJson(cutsOf(cutoutsOf(next)), cutsOf(list))) {
    return {
      path,
      reason: 'These pockets are their own mirror image on this axis, so the flip changes nothing.',
    };
  }
  const was = new Map(list.map((c) => [c.id, placeOf(c)]));
  const movedNow = new Set<string>();
  for (const c of cutoutsOf(next)) {
    if (was.get(c.id) !== placeOf(c)) {
      run.moved.set(c.id, head);
      // The op places it now, whatever an earlier change set.
      run.placed.delete(c.id);
      movedNow.add(c.id);
    }
  }
  if (narrow) {
    for (const issue of rules.issues(next)) {
      if (issue.ids.some((id) => movedNow.has(id))) run.narrow.set(key(issue), issue.mm);
    }
  }
  run.heads.add(head);
  return { params: next };
}

const ADVICE: Readonly<Record<ArrangeOpKind, string>> = {
  fit: 'Arrange the pockets with arrange.<n> and a larger gap, or move them apart with x and y.',
  arrange:
    'Give a larger gap, arrange every pocket together by leaving ids out, or move the pockets apart with x and y.',
  align: 'Align other pockets, or move the pockets apart with x and y.',
  distribute: 'Distribute other pockets, or move the pockets apart with x and y.',
  center: 'Center other pockets, or move the pockets apart with x and y.',
  flip: 'Move the pockets apart with x and y, before or after the flip.',
};

/** What a check finds, to follow "The arrangement" or another change. */
export function issueWhat(issue: PlaceIssue): string {
  const ids = issue.ids.map((id) => JSON.stringify(id)).join(' and ');
  const min = CUTOUT_CHANGE_LIMITS.WALL_MIN_MM;
  const mm = Math.round(issue.mm * 100) / 100;
  if (issue.kind === 'edge') {
    return `leaves pocket ${ids} ${mm} mm from the edge of this bin's custom footprint, where the app measures no wall, under the ${min} mm that it keeps there`;
  }
  if (issue.kind === 'near') {
    return `brings pockets ${ids} within ${mm} mm of a group with a boolean cut, which the app cannot measure, under the ${min} mm that prints well`;
  }
  return issue.kind === 'merge' || issue.kind === 'overlap' || issue.mm <= 0
    ? issue.kind === 'wall'
      ? `cuts pocket ${ids} through the bin wall`
      : `makes pockets ${ids} run into each other`
    : issue.kind === 'thin'
      ? `leaves ${mm} mm of plastic between pockets ${ids}, under the ${min} mm that prints well`
      : `leaves ${mm} mm of wall beside pocket ${ids}, under the ${min} mm that prints well`;
}

function issueReason(issue: PlaceIssue, head: string): string {
  return `The arrangement ${issueWhat(issue)}. ${ADVICE[head.split('.')[0] as ArrangeOpKind]}`;
}

/** The checks on pockets that the changes move: new ones, and ones that the floor had and that get worse. */
function addedIssues(
  before: readonly PlaceIssue[],
  after: readonly PlaceIssue[],
  changed: ReadonlyMap<string, string>
): readonly PlaceIssue[] {
  const had = new Map(before.map((issue) => [key(issue), issue]));
  return after.filter((issue) => {
    if (!issue.ids.some((id) => changed.has(id))) return false;
    const was = had.get(key(issue));
    // A whole row moved as one keeps its gaps, up to the float noise of the move.
    return was === undefined || issue.mm < was.mm - 1e-6;
  });
}

export const addedIssue = (
  before: readonly PlaceIssue[],
  after: readonly PlaceIssue[],
  changed: ReadonlyMap<string, string>
): PlaceIssue | undefined => addedIssues(before, after, changed).at(0);

// Two extrusion lines of the nozzle are the thinnest plastic that prints as a wall.
const NOZZLE_LINES = 2;

/** The changes prepared again on the bin at `size`, as the call after a resize prepares them. */
export type Replay = (size: Size) => ProposeCutoutChangesData | null;

// As the editor's packing: growing the bin moves the rows, so the size is tried again.
const MAX_GROWS = 4;

type RoomVerdict =
  | { readonly kind: 'room'; readonly size: Size }
  | { readonly kind: 'blocked'; readonly size: Size; readonly reason: string };

const sizeIn = (room: readonly RoomChange[] | undefined): Size | null => {
  const width = room?.find((change) => change.path === 'width')?.value;
  const depth = room?.find((change) => change.path === 'depth')?.value;
  return width === undefined || depth === undefined ? null : { width, depth };
};

/**
 * The size at which the call after a resize goes through, or the refusal it
 * would still meet there, or null when no size up to the last grow holds it.
 */
function roomThatHolds(first: Size, replay: Replay): RoomVerdict | null {
  let size = first;
  for (let attempt = 0; attempt < MAX_GROWS; attempt++) {
    const verdict = replay(size);
    if (verdict === null) return null;
    if (verdict.outcome === 'applied') return { kind: 'room', size };
    const next = sizeIn(verdict.room);
    if (next === null) return { kind: 'blocked', size, reason: verdict.reason };
    size = next;
  }
  return null;
}

type OffFloor = ReturnType<ArrangeRules['offFloor']>;

interface FloorWords {
  readonly puts: string;
  readonly named: (id: string, by: string) => string;
  /** The way out when no bin size holds the pockets. */
  readonly less: string;
  /** The way out when the floor holds the pockets, or null to name a room for those too. */
  readonly move: ((off: OffFloor, pushed: readonly string[]) => string | null) | null;
}

const ARRANGED: FloorWords = {
  puts: 'The arrangement puts',
  named: (id) => id,
  less: 'Arrange fewer pockets at once.',
  move: null,
};

function pastFloor(
  after: Settings,
  changed: ReadonlyMap<string, string>,
  rules: ArrangeRules,
  replay: Replay | null,
  words: FloorWords
): Refusal | null {
  const off = rules.offFloor(after);
  const pushed = off.ids.filter((id) => changed.has(id));
  const first = pushed.at(0);
  if (first === undefined) return null;
  const path = changed.get(first) ?? first;
  const names = pushed.map((id) => JSON.stringify(words.named(id, changed.get(id) ?? id)));
  const what = `${words.puts} ${names.join(', ')} past the floor`;
  if (!off.grows) {
    return {
      path,
      reason: `${what}, and this tool cannot grow a bin with a custom footprint. ${words.less} Only the bin designer makes room in such a bin.`,
    };
  }
  const move = words.move?.(off, pushed) ?? null;
  if (move !== null) return { path, reason: `${what}. ${move}` };
  // Inside a replay, the room is the next size to try.
  const verdict =
    off.room === null
      ? null
      : replay === null
        ? { kind: 'room' as const, size: off.room }
        : roomThatHolds(off.room, replay);
  if (verdict === null) {
    const fix = off.fits
      ? 'The floor holds them together as they are, so center or arrange them, or move them with x and y.'
      : `No bin size that the designer allows holds them. ${words.less}`;
    return { path, reason: `${what}. ${fix}` };
  }
  const room = verdict.size;
  if (verdict.kind === 'blocked') {
    return {
      path,
      reason: `${what}. At ${room.width} x ${room.depth} grid units, which holds them, the app would still refuse it: ${verdict.reason}`,
    };
  }
  return {
    path,
    reason: `${what}. The bin needs ${room.width} x ${room.depth} grid units, and this tool does not resize the bin.`,
    room: [
      { path: 'width', value: room.width },
      { path: 'depth', value: room.depth },
    ],
  };
}

/**
 * The builder clips a pocket past the floor and reports nothing, so a change
 * that adds, moves, sizes or repeats one is refused here. An op's pockets are left to
 * `arrangeProblem`.
 */
export function placedProblem(
  open: Settings,
  after: Settings,
  touched: ReadonlyMap<string, string>,
  moved: ReadonlyMap<string, string>,
  floor: { readonly width: number; readonly depth: number },
  rules: ArrangeRules,
  replay: Replay | null
): Refusal | null {
  const placed = new Map(
    [...touched].filter(
      ([id, by]) => !moved.has(id) && (by.startsWith('new.') || by.startsWith(`${id}.`))
    )
  );
  const changed = changedBy(open, after, placed);
  if (changed.size === 0) return null;
  return pastFloor(after, changed, rules, replay, {
    puts: 'These changes put',
    // The model knows a new pocket by its change, and not by the id that the editor gives it.
    named: (id, by) => (by.startsWith('new.') ? by : id),
    less: 'Make the pocket smaller, or give it another x, y or rotation.',
    // A bigger bin for a pocket that only sits in the wrong place would cost the reader a drawer cell.
    move: (off, pushed) => {
      if (!pushed.every((id) => off.movable.includes(id))) return null;
      const repeated = cutoutsOf(after).some((c) => pushed.includes(c.id) && c.array !== undefined);
      return `The floor is ${floor.width} x ${floor.depth} mm, which holds each of them, so give x and y values that keep the whole pocket on the floor.${repeated ? ' Each copy of a repeat counts, so a smaller pitch or fewer copies also work.' : ''}`;
    },
  });
}

const setsOf = (params: Settings): string[] => Object.keys(params.cutoutToolSets ?? {});

/**
 * Whether a check is between two parts of a set that the changes add. The finger channel of a set
 * cuts through its pockets on purpose, and an op moves the set as one piece.
 */
function insideNewSet(open: Settings, after: Settings): (issue: PlaceIssue) => boolean {
  const had = new Set(setsOf(open));
  const added = new Set(setsOf(after).filter((id) => !had.has(id)));
  const setOf = new Map(
    cutoutsOf(after)
      .filter((c) => c.toolSetPart !== undefined)
      .map((c) => [c.id, c.parentGroups?.find((id) => added.has(id))])
  );
  return ({ ids }) => {
    const set = setOf.get(ids[0]);
    return set !== undefined && ids.length > 1 && ids.every((id) => setOf.get(id) === set);
  };
}

/** The arranged pockets stand, with the least plastic that an arrange gap under the plastic that prints well leaves. */
export type Arranged = { readonly thinMm: number | null };

/**
 * Why the arranged pockets cannot stand: an op that puts a pocket off the
 * floor, or that adds a pocket check that the floor did not have. Thin plastic
 * stands where an arrange gap asked for it, between pockets and beside the wall
 * that the packing keeps the same gap from, down to two lines of the reader's nozzle.
 */
export function arrangeProblem(
  open: Settings,
  after: Settings,
  run: Pick<ArrangeRun, 'heads' | 'moved' | 'narrow'>,
  rules: ArrangeRules,
  replay: Replay | null
): Refusal | Arranged {
  // A pocket that ends where it was keeps the faults that it had.
  const changed = changedBy(open, after, run.moved);
  const floored = pastFloor(after, changed, rules, replay, ARRANGED);
  if (floored !== null) return floored;
  const isOwn = insideNewSet(open, after);
  const added = addedIssues(rules.issues(open), rules.issues(after), changed).filter(
    (issue) => !isOwn(issue)
  );
  const nozzle = rules.nozzleMm();
  const least = nozzle === null ? null : Math.round(NOZZLE_LINES * nozzle * 100) / 100;
  const asked = (issue: PlaceIssue): boolean => {
    const left = run.narrow.get(key(issue));
    return (
      least !== null &&
      least < CUTOUT_CHANGE_LIMITS.WALL_MIN_MM &&
      (issue.kind === 'thin' || issue.kind === 'wall') &&
      left !== undefined &&
      issue.mm >= left - 1e-6
    );
  };
  const stands = (issue: PlaceIssue): boolean =>
    asked(issue) && least !== null && issue.mm >= least - 1e-6;
  const refused = added.find((issue) => !stands(issue));
  if (refused !== undefined) {
    const heads = new Set(refused.ids.flatMap((id) => changed.get(id) ?? []));
    // The last op that moved a pocket of the check made it.
    const by = [...run.heads].reverse().find((head) => heads.has(head)) ?? '';
    const reason = asked(refused)
      ? `The arrangement ${issueWhat(refused)}. Plastic can go down to ${least} mm, two lines of the nozzle in the reader's print settings, so give a larger gap.`
      : issueReason(refused, by);
    return { path: by, reason };
  }
  return { thinMm: added.length === 0 ? null : Math.min(...added.map((issue) => issue.mm)) };
}

/** The ops of the changes, in order, for the card: a fit with its smallest bin. */
export function opChanges(
  set: readonly { readonly path: string; readonly value: unknown }[],
  fits: ReadonlyMap<string, Size>
): { readonly path: string; readonly from: null; readonly to: unknown }[] {
  return set
    .filter((change) => isArrangeHead(change.path))
    .map((change) => {
      const smallest = fits.get(change.path);
      return {
        path: change.path,
        from: null,
        to: {
          kind: change.path.split('.')[0],
          ...(change.value as object),
          ...(smallest ? { smallest } : {}),
        },
      };
    });
}

/**
 * The last fit, measured again on the pockets as the whole call leaves them,
 * needs the bin's own size: a later change in the call can shrink a pocket.
 * The packing gives the bin's own size also when no size holds the pockets,
 * so a pocket past the floor says nothing.
 */
export function fitAtSmallest(
  after: Settings,
  fitOps: ReadonlyMap<string, Extract<ArrangeOp, { kind: 'fit' }>>,
  rules: Pick<ArrangeRules, 'smallestBin' | 'offFloor'>
): boolean {
  const op = [...fitOps.values()].at(-1);
  if (op === undefined || rules.offFloor(after).ids.length > 0) return false;
  const smallest = rules.smallestBin(after, op);
  return (
    smallest !== null &&
    smallest.width === Number(after.width) &&
    smallest.depth === Number(after.depth)
  );
}

/**
 * The smaller bin that a fit leaves the pockets in, as propose_design_changes
 * takes it, when the design that Apply writes stands in it: the designer
 * takes the size, every copy stays on the floor, and no check is added.
 */
export function fitRoom(
  after: Settings,
  fits: ReadonlyMap<string, Size>,
  rules: ArrangeRules & { readonly design: DesignRules }
): BinRoom | undefined {
  const smallest = [...fits.values()].at(-1);
  if (smallest === undefined) return undefined;
  const current = { width: Number(after.width), depth: Number(after.depth) };
  const within = smallest.width <= current.width && smallest.depth <= current.depth;
  const smaller = smallest.width < current.width || smallest.depth < current.depth;
  if (!within || !smaller) return undefined;
  const shrunk = rules.design.write(after, { ...smallest });
  if (rules.design.check(shrunk, after) !== null) return undefined;
  if (rules.offFloor(shrunk).ids.length > 0) return undefined;
  const everyPocket = new Map(cutoutsOf(after).map((c) => [c.id, '']));
  if (addedIssue(rules.issues(after), rules.issues(shrunk), everyPocket)) return undefined;
  return [
    { path: 'width', value: smallest.width },
    { path: 'depth', value: smallest.depth },
  ];
}
