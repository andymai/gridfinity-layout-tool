import { z } from 'zod';
import { CONSTRAINTS } from '@/core/constants';
import { CHECK_LIMITS, CHECK_MODES, checkFinding } from './checks';

const isGridSize = (value: number): boolean =>
  value >= CONSTRAINTS.GRID_MIN && value <= CONSTRAINTS.GRID_MAX && Number.isInteger(value * 2);

/**
 * A task command from the app panel's command menu. The panel parses what
 * the reader typed and sends this with the question; the server words fixed
 * guidance for it after the question, and signs it into the turn.
 */
const planCommand = z
  .object({
    name: z.literal('plan'),
    width: z.number().positive().max(100_000),
    depth: z.number().positive().max(100_000),
    /** u: grid units, which plan_layout takes in whole or half units; the others measure a drawer. */
    unit: z.enum(['mm', 'cm', 'in', 'u']),
    /** What the drawer holds, in the reader's words. */
    holds: z.string().max(200).optional(),
  })
  .strict()
  .refine(
    (command) => command.unit !== 'u' || (isGridSize(command.width) && isGridSize(command.depth)),
    'A grid is 0.5 to 50 units on each side, in whole or half units.'
  );

/** /check: the app's own checks of the tool on screen, as findings that the server words. */
const checkCommand = z
  .object({
    name: z.literal('check'),
    mode: z.enum(CHECK_MODES),
    findings: z.array(checkFinding).max(CHECK_LIMITS.FINDINGS),
  })
  .strict();

/** /arrange: the pockets of the open design, arranged with the cutout editor's own tools. */
const arrangeCommand = z.object({ name: z.literal('arrange') }).strict();

/** /smooth: the traced outlines of the open design, cleaned up with the cutout editor's own tool. */
const smoothCommand = z.object({ name: z.literal('smooth') }).strict();

export const askCommand = z.union([planCommand, checkCommand, arrangeCommand, smoothCommand]);
export type AskCommand = z.infer<typeof askCommand>;
export type PlanCommand = z.infer<typeof planCommand>;
export type CheckCommand = z.infer<typeof checkCommand>;
