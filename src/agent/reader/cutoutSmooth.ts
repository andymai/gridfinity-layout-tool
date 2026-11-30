import { smoothOp } from '@/agent/contract';
import type { SmoothOp } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';
import type { ArrangeRun } from './cutoutArrange';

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
