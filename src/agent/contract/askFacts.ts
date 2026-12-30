import { z } from 'zod';

const COUNT_MAX = 10_000;

/** The questions that a new chat offers. Each trace names the one that was asked, so an id never changes its meaning. */
export const STARTER_IDS = [
  'fix',
  'fixBin',
  'fixPlate',
  'fill',
  'fillRest',
  'add',
  'stash',
  'plan',
  'scoop',
  'compartments',
  'labelTab',
  'toolSet',
  'newBin',
  'pack',
  'fingerAccess',
  'spacePockets',
  'looserFit',
  'joinPieces',
  'magnets',
  'eco',
] as const;
export type StarterId = (typeof STARTER_IDS)[number];

/** How a question started. `typed` is the reader's own; the others name what gave its text. */
const ASK_FROM = [
  'typed',
  'suggestion',
  'reply',
  'button',
  'shortcut',
  'palette',
  'help',
  'menu',
  'warning',
  'scan',
  'part',
  'toolbar',
  'whatsNew',
] as const;
export type AskFrom = (typeof ASK_FROM)[number];

export interface AskOrigin {
  readonly from: AskFrom;
  readonly starter?: StarterId;
}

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
    // An id that a newer app added drops only itself.
    from: z.enum(ASK_FROM).optional().catch(undefined),
    starter: z.enum(STARTER_IDS).optional().catch(undefined),
    /** The level that the app gave the chat at its start. `picked`: the reader chose one, so the chat is in no comparison. */
    start: z.enum(['quick', 'standard', 'picked']).optional().catch(undefined),
  })
  .strict();

export type AskFacts = z.infer<typeof askFactsSchema>;
