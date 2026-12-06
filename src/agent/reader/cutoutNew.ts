import { POCKET_OPTIONS, newPathPocket, newPocket } from '@/agent/contract';
import type { NewPathPocket, NewPocket, PocketOption } from '@/agent/contract';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';

type Settings = Record<string, unknown>;

/** The editor's steps that place a new pocket. */
export interface NewPocketRules {
  /** The design with a new pocket on top of the others, as the editor places one. */
  add(params: Settings, pocket: NewPocket, id: string): Settings;
  /** The same for a pocket with its own outline, or why the builder would not cut that outline. */
  addPath(params: Settings, pocket: NewPathPocket, id: string): Result<Settings, string>;
  /** The design after the control of one option writes the value, or why it does not take it. */
  option(
    params: Settings,
    id: string,
    field: PocketOption,
    value: unknown
  ): Result<Settings, string>;
  newId(): string;
}

/** The design with each option that the new pocket names, set as its control sets it. */
function withOptions(
  params: Settings,
  id: string,
  pocket: NewPocket | NewPathPocket,
  rules: NewPocketRules
): Result<Settings, string> {
  let next = params;
  for (const field of POCKET_OPTIONS) {
    const value = pocket[field];
    if (value === undefined) continue;
    const set = rules.option(next, id, field, value);
    if (!isOk(set)) return set;
    next = set.value;
  }
  return ok(next);
}

export const parseReason = (
  issue: { path: PropertyKey[]; message: string } | undefined,
  subject: string,
  fallback: string
): string => `${issue?.path.join('.') || subject}: ${issue?.message ?? fallback}`;

/** The design with the pocket of `new.<n>` on it, or why the value is no pocket that the editor cuts. */
export function addNewPocket(
  params: Settings,
  head: string,
  value: unknown,
  rules: NewPocketRules,
  added: Map<string, string>
): Result<Settings, string> {
  if (added.has(head)) return err(`${head} already names a new pocket in these changes.`);
  if ((value as { shape?: unknown } | null)?.shape === 'path') {
    const drawn = newPathPocket.safeParse(value);
    if (!drawn.success)
      return err(parseReason(drawn.error.issues.at(0), 'the pocket', 'not a pocket'));
    const id = rules.newId();
    const placed = rules.addPath(params, drawn.data, id);
    if (!isOk(placed)) return placed;
    added.set(head, id);
    return withOptions(placed.value, id, drawn.data, rules);
  }
  const pocket = newPocket.safeParse(value);
  if (!pocket.success)
    return err(parseReason(pocket.error.issues.at(0), 'the pocket', 'not a pocket'));
  if (pocket.data.taper !== undefined && pocket.data.shape !== 'trapezoid')
    return err('Only a trapezoid takes a taper.');
  const id = rules.newId();
  added.set(head, id);
  return withOptions(rules.add(params, pocket.data, id), id, pocket.data, rules);
}
