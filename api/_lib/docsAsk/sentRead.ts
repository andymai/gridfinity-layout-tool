import { randomUUID } from 'crypto';
import { z } from 'zod';
import type { AgentEvent } from './agent.js';
import type { ClientTools } from './clientTools.js';

const SENT_READS = [
  'read_my_layout',
  'read_my_design',
  'read_my_baseplate',
  'read_my_cutouts',
] as const;
const ID_PREFIX = 'toolu_sent_';

export const sentReadSchema = z.object({ name: z.enum(SENT_READS), data: z.unknown() }).strict();

export function sentRead({ name, data }: z.infer<typeof sentReadSchema>) {
  const id = `${ID_PREFIX}${randomUUID().replaceAll('-', '')}`;
  return {
    call: { type: 'tool_use' as const, id, name, input: {} },
    result: { callId: id, status: 'shared' as const, data },
  };
}
export type SentRead = ReturnType<typeof sentRead>;

export const opensWithRead = (
  messages: readonly (readonly { readonly type: string; readonly id?: string }[])[]
): boolean => messages.at(0)?.at(0)?.id?.startsWith(ID_PREFIX) === true;

export function sentReadStep(
  { call }: SentRead,
  clientTools: ClientTools
): Extract<AgentEvent, { type: 'step' }> {
  const tool = clientTools.get(call.name);
  return {
    type: 'step',
    id: call.id,
    kind: tool?.kind ?? 'yours',
    state: 'done',
    label: tool?.label(call.input) ?? call.name,
    ...tool?.step,
  };
}
