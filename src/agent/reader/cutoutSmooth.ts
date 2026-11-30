import { smoothOp } from '@/agent/contract';
import type { SmoothOp } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';
import { addedIssue, issueWhat, type ArrangeRules, type ArrangeRun } from './cutoutArrange';

type Settings = Record<string, unknown>;

/** What the cutout editor's Outline cleanup does to one pocket. */
export type SmoothStep =
  | { readonly outcome: 'smoothed'; readonly params: Settings }
  /** The pocket has no outline to clean: it is not a traced or drawn path. */
  | { readonly outcome: 'notPath' }
  /** No cleaned outline holds the original, or the one that comes out crosses itself. */
  | { readonly outcome: 'none' };

export type PocketSmooth = (params: Settings, op: SmoothOp) => SmoothStep;

const SMOOTH_HEAD = /^smooth\.[1-9][0-9]?$/;

export const isSmoothHead = (head: string): boolean => SMOOTH_HEAD.test(head);

/**
 * The editor's Outline cleanup of one pocket. `added` names the pocket by this
 * change's path, so the place rules after the changes name it too.
 */
export function applySmooth(
  params: Settings,
  path: string,
  head: string,
  value: unknown,
  smooth: PocketSmooth,
  added: Map<string, string>,
  run: ArrangeRun
): { readonly params: Settings } | { readonly path: string; readonly reason: string } {
  if (path !== head) return { path, reason: `Set the whole cleanup at ${head}, as one object.` };
  if (added.has(head)) return { path, reason: `${head} already names a cleanup in these changes.` };
  const parsed = smoothOp.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    return {
      path,
      reason: `${issue?.path.join('.') || 'the cleanup'}: ${issue?.message ?? 'not a cleanup'}`,
    };
  }
  const op = parsed.data;
  if (op.simplify === 0 && !op.curves && !op.straighten && !op.roundInside) {
    return {
      path,
      reason:
        'This cleanup changes nothing. Set simplify above 0, or curves, straighten or roundInside.',
    };
  }
  // The editor starts every setting from the outline as it stood, so cleanups never compound.
  if ([...run.smooths.values()].some((earlier) => earlier.id === op.id)) {
    return { path, reason: 'Give each pocket one cleanup, with all its settings.' };
  }
  const list = Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];
  if (!list.some((c) => c.id === op.id)) {
    return { path, reason: `The floor has no pocket with the id ${JSON.stringify(op.id)}.` };
  }
  const step = smooth(params, op);
  const named = JSON.stringify(op.id);
  switch (step.outcome) {
    case 'notPath':
      return {
        path,
        reason: `${named} is not a traced or drawn outline (shape path), so the Outline cleanup does not take it.`,
      };
    case 'none':
      return {
        path,
        reason: `No cleaned outline of ${named} holds the original at these settings. Try a smaller simplify, or leave curves or straighten off.`,
      };
    case 'smoothed':
      added.set(head, op.id);
      run.smooths.set(head, op);
      return { params: step.params };
  }
}

const SMOOTH_ADVICE =
  'Give a smaller simplify, or move the pockets apart and in from the walls with x and y.';

/**
 * Why the cleaned pockets cannot stand where they are: past the floor, or
 * closer to a wall or another pocket than before. The cleanup only grows a
 * pocket, so this, not the corner rule, places it.
 */
export function smoothProblem(
  open: Settings,
  after: Settings,
  smooths: ReadonlyMap<string, SmoothOp>,
  rules: ArrangeRules
): { readonly path: string; readonly reason: string } | null {
  const cleaned = new Map([...smooths].map(([head, op]) => [op.id, head]));
  try {
    const past = rules.offFloor(after).ids.find((id) => cleaned.has(id));
    if (past !== undefined) {
      return {
        path: cleaned.get(past) ?? '',
        reason: `The cleanup puts ${JSON.stringify(past)} past the floor. ${SMOOTH_ADVICE}`,
      };
    }
    const added = addedIssue(rules.issues(open), rules.issues(after), cleaned);
    if (added === undefined) return null;
    const by = added.ids.map((id) => cleaned.get(id)).find((head) => head !== undefined) ?? '';
    return { path: by, reason: `The cleanup ${issueWhat(added)}. ${SMOOTH_ADVICE}` };
  } catch {
    return {
      path: [...smooths.keys()].at(0) ?? '',
      reason: 'The cutout editor could not check these changes.',
    };
  }
}

type PocketChange = { readonly path: string; readonly from: unknown; readonly to: unknown };

/** The pocket changes with each cleanup just before the pocket that it changes. */
export function besideTheirPockets(
  smooths: ReadonlyMap<string, SmoothOp>,
  pockets: readonly PocketChange[]
): PocketChange[] {
  const entry = ([head, op]: [string, SmoothOp]): PocketChange => ({
    path: head,
    from: null,
    to: { kind: 'smooth', ...op },
  });
  const byPocket = new Map([...smooths].map((smooth) => [`cutouts.${smooth[1].id}`, smooth]));
  const shown = new Set(pockets.map((pocket) => pocket.path));
  return [
    // A cleanup that leaves its pocket as it was has no pocket line to stand by.
    ...[...byPocket].filter(([path]) => !shown.has(path)).map(([, smooth]) => entry(smooth)),
    ...pockets.flatMap((pocket) => {
      const smooth = byPocket.get(pocket.path);
      return smooth ? [entry(smooth), pocket] : [pocket];
    }),
  ];
}
