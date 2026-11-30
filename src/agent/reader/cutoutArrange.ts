import { ARRANGE_OPS, CUTOUT_CHANGE_LIMITS, arrangeOps } from '@/agent/contract';
import type { ArrangeOp, ArrangeOpKind, RoomChange } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';

type Settings = Record<string, unknown>;

/** A pocket check that the place of the pockets decides. */
export interface PlaceIssue {
  readonly kind: 'merge' | 'wall' | 'thin';
  readonly ids: readonly string[];
  /** Plastic left between the cuts, or in the wall, in mm. */
  readonly mm: number;
}

/** The cutout editor's arrange tools and the checks of their result, given to the preparer. */
export interface ArrangeRules {
  /** The design after one of the editor's arrange tools, on whole groups. */
  arrange(params: Settings, op: ArrangeOp): Settings;
  /** The pockets off the floor, and the size that the editor's Grow bin to fit gives, or null. */
  offFloor(params: Settings): {
    readonly ids: readonly string[];
    readonly room: { readonly width: number; readonly depth: number } | null;
  };
  /** The editor's pocket checks that the place of the pockets decides. */
  issues(params: Settings): readonly PlaceIssue[];
}

type Step =
  | { readonly params: Settings }
  | { readonly path: string; readonly reason: string; readonly room?: readonly RoomChange[] };

const OP_HEAD = new RegExp(`^(${ARRANGE_OPS.join('|')})\\.[1-9][0-9]?$`);

export const isArrangeHead = (head: string): boolean => OP_HEAD.test(head);

const cutoutsOf = (params: Settings): readonly Cutout[] =>
  Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];

const placeOf = (c: Cutout): string => `${c.x},${c.y},${c.rotation}`;

/** The ops of one call: the pockets that each one moves, by the op's path. */
export interface ArrangeRun {
  readonly heads: Set<string>;
  readonly moved: Map<string, string>;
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
  const kind = head.split('.')[0] as ArrangeOpKind;
  const parsed = arrangeOps[kind].safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    return {
      path,
      reason: `${issue?.path.join('.') || 'the op'}: ${issue?.message ?? 'not an op'}`,
    };
  }
  const op = { kind, ...parsed.data } as ArrangeOp;
  const list = cutoutsOf(params);
  const known = new Set(list.map((c) => c.id));
  const missing = op.ids?.find((id) => !known.has(id));
  if (missing !== undefined) {
    return { path, reason: `The floor has no pocket with the id ${JSON.stringify(missing)}.` };
  }
  const next = rules.arrange(params, op);
  const was = new Map(list.map((c) => [c.id, placeOf(c)]));
  for (const c of cutoutsOf(next)) {
    if (was.get(c.id) !== placeOf(c)) run.moved.set(c.id, head);
  }
  run.heads.add(head);
  return { params: next };
}

const key = (issue: PlaceIssue): string => `${issue.kind}:${[...issue.ids].sort().join(',')}`;

function issueReason(issue: PlaceIssue): string {
  const ids = issue.ids.map((id) => JSON.stringify(id)).join(' and ');
  const min = CUTOUT_CHANGE_LIMITS.WALL_MIN_MM;
  const mm = Math.round(issue.mm * 100) / 100;
  const what =
    issue.kind === 'merge'
      ? `makes pockets ${ids} run into each other`
      : issue.kind === 'thin'
        ? `leaves ${mm} mm of plastic between pockets ${ids}, under the ${min} mm that prints well`
        : `leaves ${mm} mm of wall beside pocket ${ids}, under the ${min} mm that prints well`;
  return `The arrangement ${what}. Give a larger gap, arrange fewer pockets, or move them apart with x and y.`;
}

/**
 * Why the arranged pockets cannot stand, or null: an op that puts a pocket off
 * the floor, or that adds a pocket check that the floor did not have.
 */
export function arrangeProblem(
  open: Settings,
  after: Settings,
  moved: ReadonlyMap<string, string>,
  rules: ArrangeRules
): Step | null {
  const off = rules.offFloor(after);
  const offBefore = new Set(rules.offFloor(open).ids);
  const pushed = off.ids.filter((id) => moved.has(id) && !offBefore.has(id));
  const first = pushed.at(0);
  if (first !== undefined) {
    const path = moved.get(first) ?? first;
    const what = `The arrangement puts ${pushed.map((id) => JSON.stringify(id)).join(', ')} past the floor`;
    if (off.room === null) {
      return {
        path,
        reason: `${what}, and no bin size that the designer allows holds them. Arrange fewer pockets, or remove some.`,
      };
    }
    return {
      path,
      reason: `${what}. The bin needs ${off.room.width} x ${off.room.depth} grid units, and this tool does not resize the bin.`,
      room: [
        { path: 'width', value: off.room.width },
        { path: 'depth', value: off.room.depth },
      ],
    };
  }
  const had = new Set(rules.issues(open).map(key));
  const added = rules
    .issues(after)
    .find((issue) => !had.has(key(issue)) && issue.ids.some((id) => moved.has(id)));
  if (added === undefined) return null;
  const by = added.ids.map((id) => moved.get(id)).find((head) => head !== undefined);
  return { path: by ?? added.ids[0], reason: issueReason(added) };
}

/** The ops of the changes, in order, for the card. */
export function opChanges(
  set: readonly { readonly path: string; readonly value: unknown }[]
): { readonly path: string; readonly from: null; readonly to: unknown }[] {
  return set
    .filter((change) => isArrangeHead(change.path))
    .map((change) => ({
      path: change.path,
      from: null,
      to: { kind: change.path.split('.')[0], ...(change.value as object) },
    }));
}
