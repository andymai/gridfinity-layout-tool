import { fingerAccessOp } from '@/agent/contract';
import type { Result } from '@/core/result';
import { isOk } from '@/core/result';
import type { Cutout } from '@/shared/types/bin';

type Settings = Record<string, unknown>;

/** The design after the editor's Add finger access on one pocket, or why it places no cut. */
export type FingerAccess = (
  params: Settings,
  id: string,
  ids: { readonly id: string; readonly groupId: string }
) => Result<Settings, string>;

const FINGER_HEAD = /^fingerAccess\.[1-9][0-9]?$/;

export const isFingerHead = (head: string): boolean => FINGER_HEAD.test(head);

/** The editor's finger cut beside one pocket. `added` names the new cut by this change's path. */
export function addFingerAccess(
  params: Settings,
  path: string,
  head: string,
  value: unknown,
  rules: { readonly fingerAccess: FingerAccess; newId(): string; newSetId(): string },
  added: Map<string, string>
): { readonly params: Settings } | { readonly path: string; readonly reason: string } {
  if (path !== head) return { path, reason: `Set the whole op at ${head}, as one object.` };
  if (added.has(head)) {
    return { path, reason: `${head} already names a finger cut in these changes.` };
  }
  const parsed = fingerAccessOp.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues.at(0);
    return {
      path,
      reason: `${issue?.path.join('.') || 'the op'}: ${issue?.message ?? 'not a finger access op'}`,
    };
  }
  const { id } = parsed.data;
  const list = Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];
  if (!list.some((c) => c.id === id)) {
    return { path, reason: `The floor has no pocket with the id ${JSON.stringify(id)}.` };
  }
  const cutId = rules.newId();
  const placed = rules.fingerAccess(params, id, { id: cutId, groupId: rules.newSetId() });
  if (!isOk(placed)) return { path, reason: placed.error };
  added.set(head, cutId);
  return { params: placed.value };
}
