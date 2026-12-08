import { CUTOUT_CHANGE_LIMITS, smoothOp } from '@/agent/contract';
import type { SmoothOp } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';
import {
  addedIssue,
  issueWhat,
  SEPARATE_CALLS,
  type ArrangeRules,
  type ArrangeRun,
} from './cutoutArrange';

type Settings = Record<string, unknown>;

/** What the cutout editor's Outline cleanup does to one pocket. */
export type SmoothStep =
  /** `cost`: what the cleanup costs, as the pocket stood. */
  | { readonly outcome: 'smoothed'; readonly params: Settings; readonly cost: number }
  /** The pocket would cost more than the room left in this call: its rings' mm and points. */
  | {
      readonly outcome: 'tooLarge';
      readonly cost: number;
      readonly mm: number;
      readonly points: number;
    }
  /** The pocket has no outline to clean: it is not a traced or drawn path. */
  | { readonly outcome: 'notPath' }
  /** The pocket is a part of a tool set, whose outline comes from the tool catalog. */
  | { readonly outcome: 'toolSetPart' }
  /** A ring of the pocket crosses itself or has fewer than 3 points, so the builder does not cut it as drawn. */
  | { readonly outcome: 'uncut' }
  /** The pocket's islands cross or touch its outline or each other, or lie outside it or in another. */
  | { readonly outcome: 'tangled' }
  /** No cleaned outline holds the original, or the one that comes out crosses itself. */
  | { readonly outcome: 'none' }
  /** The search for an outline that holds the original stopped at its work limit, with none found. */
  | { readonly outcome: 'slow' }
  /** The pocket cuts away from its group, so a looser outline makes the group's pocket tighter. */
  | { readonly outcome: 'cutsAway'; readonly op: 'subtract' | 'exclude' }
  /** The looser outline thins an island, or reaches further under the stacking lip, past what prints. */
  | { readonly outcome: 'worse'; readonly kind: 'island' | 'lip'; readonly mm: number };

/** `room`: what this call can still spend on cleanups; no bound when left out. */
export type PocketSmooth = (params: Settings, op: SmoothOp, room?: number) => SmoothStep;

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
  if (run.smooths.size >= CUTOUT_CHANGE_LIMITS.SMOOTHS) {
    return {
      path,
      reason: `Clean at most ${CUTOUT_CHANGE_LIMITS.SMOOTHS} pockets in one call, and the rest in a later call.`,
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
  // A room is tried by running the changes again at each size, cleanups and all.
  if (run.heads.size > 0) return { path, reason: SEPARATE_CALLS };
  const used = [...run.smoothCost.values()].reduce((sum, cost) => sum + cost, 0);
  const step = smooth(params, op, CUTOUT_CHANGE_LIMITS.SMOOTH_COST - used);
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
    case 'slow':
      return {
        path,
        reason: `The cleanup of ${named} found no outline that holds the original at these settings before it reached its work limit. Try a smaller simplify, or leave curves or straighten off. The cutout editor's Outline section cleans it at any setting.`,
      };
    case 'uncut':
      return {
        path,
        reason: `A ring of ${named} crosses itself or has fewer than 3 points, so the builder does not cut it as drawn, and a cleanup could make the pocket tighter. Its outline needs a fix in the cutout editor first.`,
      };
    case 'tangled':
      return {
        path,
        reason: `The islands of ${named} cross or touch its outline or each other, lie outside it, or lie inside another island, so a cleanup cannot hold the pocket as the builder cuts it. The islands need a fix in the cutout editor first.`,
      };
    case 'tooLarge':
      return {
        path,
        reason:
          step.cost > CUTOUT_CHANGE_LIMITS.SMOOTH_COST
            ? `${named} is too long or too detailed to clean here: its outline and islands run ${Math.round(step.mm)} mm in ${step.points} points as cut. The cutout editor's Outline section cleans it.`
            : `Cleaning ${named} too would take this call past what one call cleans. Clean it in a later call.`,
      };
    case 'toolSetPart':
      return {
        path,
        reason: `${named} is a part of a tool set, whose outline comes from the tool catalog. Leave it as it is.`,
      };
    case 'cutsAway':
      return {
        path,
        reason:
          step.op === 'subtract'
            ? `${named} is the front shape of a subtract group, so a looser outline makes the group's pocket tighter. Clean the group's other shapes instead.`
            : `${named} is a shape of an exclude group, where a looser outline leaves more of the group uncut. Leave this shape as it is.`,
      };
    case 'worse': {
      const mm = Math.round(step.mm * 100) / 100;
      return {
        path,
        reason:
          step.kind === 'island'
            ? `The cleanup leaves islands of ${mm} mm in ${named}, too thin to print. Give a smaller simplify or roundInside.`
            : `The cleanup reaches ${named} ${mm} mm under the stacking lip. Give a smaller simplify, or move the pocket in from the wall with x and y.`,
      };
    }
    case 'smoothed':
      added.set(head, op.id);
      run.smooths.set(head, op);
      run.smoothCost.set(head, step.cost);
      return { params: step.params };
  }
}

const SMOOTH_ADVICE =
  'Move the pockets apart and in from the walls with x and y, or give a smaller simplify.';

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
    // A pocket that was past the floor before keeps that fault, as the corner rule keeps one.
    const already = new Set(rules.offFloor(open).ids);
    const past = rules.offFloor(after).ids.find((id) => cleaned.has(id) && !already.has(id));
    if (past !== undefined) {
      return {
        path: cleaned.get(past) ?? '',
        reason: `With these changes, the cleanup puts ${JSON.stringify(past)} past the floor. ${SMOOTH_ADVICE}`,
      };
    }
    const added = addedIssue(rules.issues(open), rules.issues(after), cleaned);
    if (added === undefined) return null;
    const by = added.ids.map((id) => cleaned.get(id)).find((head) => head !== undefined) ?? '';
    return {
      path: by,
      reason: `With these changes, the cleanup ${issueWhat(added)}. ${SMOOTH_ADVICE}`,
    };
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
