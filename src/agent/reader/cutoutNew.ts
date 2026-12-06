import { newPathPocket, newPocket } from '@/agent/contract';
import type { NewPathPocket, NewPocket } from '@/agent/contract';

type Settings = Record<string, unknown>;

/** The editor's steps that place a new pocket. */
export interface NewPocketRules {
  /** The design with a new pocket on top of the others, as the editor places one. */
  add(params: Settings, pocket: NewPocket, id: string): Settings;
  /** The same for a pocket with its own outline, or why the builder would not cut that outline. */
  addPath(
    params: Settings,
    pocket: NewPathPocket,
    id: string
  ): { readonly params: Settings } | { readonly reason: string };
  newId(): string;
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
): { readonly params: Settings } | { readonly reason: string } {
  if (added.has(head)) return { reason: `${head} already names a new pocket in these changes.` };
  if ((value as { shape?: unknown } | null)?.shape === 'path') {
    const drawn = newPathPocket.safeParse(value);
    if (!drawn.success)
      return { reason: parseReason(drawn.error.issues.at(0), 'the pocket', 'not a pocket') };
    const id = rules.newId();
    const placed = rules.addPath(params, drawn.data, id);
    if ('params' in placed) added.set(head, id);
    return placed;
  }
  const pocket = newPocket.safeParse(value);
  if (!pocket.success)
    return { reason: parseReason(pocket.error.issues.at(0), 'the pocket', 'not a pocket') };
  if (pocket.data.taper !== undefined && pocket.data.shape !== 'trapezoid')
    return { reason: 'Only a trapezoid takes a taper.' };
  const id = rules.newId();
  added.set(head, id);
  return { params: rules.add(params, pocket.data, id) };
}
