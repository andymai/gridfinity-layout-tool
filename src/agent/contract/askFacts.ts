import { z } from 'zod';

const COUNT_MAX = 10_000;

/**
 * What a request tells its trace about the panel that sent it, under the
 * reader's analytics switch. Nothing in it is the reader's.
 */
export const askFactsSchema = z
  .object({
    /** One id for each page load: a reload or a second tab gets a new one. */
    load: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
    /** The question went again from Retry. */
    retry: z.literal(true).optional(),
    /** The answers on screen before this one. */
    shown: z.number().int().min(0).max(COUNT_MAX),
    /** The exchanges on screen before this one whose signed turn the panel kept. */
    stored: z.number().int().min(0).max(COUNT_MAX),
  })
  .strict();

export type AskFacts = z.infer<typeof askFactsSchema>;
