import { applyFixOp } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';
import type { ArrangeRun, PocketFixKind } from './cutoutArrange';

type Settings = Record<string, unknown>;

/** What the editor's Fix button would do for one pocket. */
export type PocketFixStep =
  | { readonly outcome: 'fixed'; readonly params: Settings; readonly kind: PocketFixKind }
  /** The pocket has a fix of each kind, and the change names neither. */
  | { readonly outcome: 'choose'; readonly kinds: readonly PocketFixKind[] }
  /** The fix leaves the finding that it is for, as on a fill too thin for it. */
  | { readonly outcome: 'stuck'; readonly kind: PocketFixKind }
  | { readonly outcome: 'none' };

/** The fix that the editor's pocket checks offer for a pocket, as its Fix button writes it. */
export type PocketFix = (params: Settings, id: string, kind?: PocketFixKind) => PocketFixStep;

const WORDS: Readonly<Record<PocketFixKind, string>> = {
  floor: 'thin floor',
  island: 'thin islands',
};

const FIX_HEAD = /^applyFix\.[1-9][0-9]?$/;

export const isFixHead = (head: string): boolean => FIX_HEAD.test(head);

/**
 * The editor's own fix for one pocket. `added` names the pocket by this
 * change's path, so the place rules after the changes name it too.
 */
export function applyFix(
  params: Settings,
  path: string,
  head: string,
  value: unknown,
  fix: PocketFix,
  added: Map<string, string>,
  run: ArrangeRun
): { readonly params: Settings } | { readonly path: string; readonly reason: string } {
  if (path !== head) return { path, reason: `Set the whole fix at ${head}, as one object.` };
  if (added.has(head)) return { path, reason: `${head} already names a fix in these changes.` };
  const parsed = applyFixOp.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    return {
      path,
      reason: `${issue?.path.join('.') || 'the fix'}: ${issue?.message ?? 'not a fix'}`,
    };
  }
  const { id, kind } = parsed.data;
  const list = Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];
  if (!list.some((c) => c.id === id)) {
    return { path, reason: `The floor has no pocket with the id ${JSON.stringify(id)}.` };
  }
  const step = fix(params, id, kind);
  const named = JSON.stringify(id);
  switch (step.outcome) {
    case 'none': {
      const what = kind ? WORDS[kind] : 'thin floor or thin islands';
      return {
        path,
        reason: `The cutout editor's pocket checks offer no fix for ${named}: they find no ${what} on it. Move or resize it with its fields or an arrange op.`,
      };
    }
    case 'choose':
      return {
        path,
        reason: `${named} has a fix for each of ${step.kinds.join(' and ')}. Set kind to the one to fix, as {id, kind}.`,
      };
    case 'stuck':
      return {
        path,
        reason: `The cutout editor's fix for the ${WORDS[step.kind]} of ${named} would still leave it under 1.2 mm, as the fill is too thin. Make the fill deeper (cutoutConfig.topOffset of the design), or the cut shallower.`,
      };
    case 'fixed':
      added.set(head, id);
      run.fixes.set(head, step.kind);
      return { params: step.params };
  }
}
