import { applyFixOp } from '@/agent/contract';
import type { Cutout } from '@/shared/types/bin';
import type { ArrangeRun, PocketFixKind } from './cutoutArrange';

type Settings = Record<string, unknown>;

/** The fix that the editor's pocket checks offer for a pocket, as its Fix button writes it. */
export type PocketFix = (
  params: Settings,
  id: string
) => { readonly params: Settings; readonly kind: PocketFixKind } | null;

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
  const { id } = parsed.data;
  const list = Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];
  if (!list.some((c) => c.id === id)) {
    return { path, reason: `The floor has no pocket with the id ${JSON.stringify(id)}.` };
  }
  const fixed = fix(params, id);
  if (fixed === null) {
    return {
      path,
      reason: `The cutout editor's pocket checks offer no fix for ${JSON.stringify(id)}: they find no thin floor or thin island on it. Move or resize it with its fields or an arrange op.`,
    };
  }
  added.set(head, id);
  run.fixes.set(head, fixed.kind);
  return { params: fixed.params };
}
