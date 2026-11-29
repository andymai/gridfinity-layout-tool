import { z } from 'zod';

/**
 * A task command from the app panel's command menu. The panel parses what
 * the reader typed and sends this with the question; the server words fixed
 * guidance for it after the question, and signs it into the turn.
 */
export const askCommand = z.discriminatedUnion('name', [
  z
    .object({
      name: z.literal('plan'),
      width: z.number().positive().max(100_000),
      depth: z.number().positive().max(100_000),
      /** u: grid units; the others measure a drawer. */
      unit: z.enum(['mm', 'cm', 'in', 'u']),
      /** What the drawer holds, in the reader's words. */
      holds: z.string().max(200).optional(),
    })
    .strict(),
]);
export type AskCommand = z.infer<typeof askCommand>;
