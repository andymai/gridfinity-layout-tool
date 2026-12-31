import { z } from 'zod';

/** The app says nothing of the allowance while less than this part of it is used. */
export const ALLOWANCE_NOTICE_PERCENT = 80;

/** About how many questions on Standard one on Deep takes from the allowance. */
export const DEEP_IN_QUESTIONS = 3;

/**
 * What a response says of the asker's pass, as `supporter`. Null: this account
 * has none. Absent: the server still sells credits, or it could not read the pass.
 */
export const supporterSchema = z.object({
  /** When the account stops being a Supporter. */
  until: z.iso.datetime(),
  /**
   * No time runs: the allowance of a gift makes the Supporter, until it pays for
   * nothing more. `until` is then only a time that is always ahead.
   */
  noEnd: z.literal(true).optional(),
  /** A monthly payment gives the time up to `until`, and the next one moves it. */
  member: z.literal(true).optional(),
  /**
   * The end of the bought days, while they run. A payment for days moves it,
   * and `until` only when no membership ends later.
   */
  boughtUntil: z.iso.datetime().optional(),
  /** When a Ko-fi reward that the app thanks for last landed. A renewal of a running membership does not move it. */
  kofiAt: z.iso.datetime().optional(),
  /** Absent under `ALLOWANCE_NOTICE_PERCENT`. */
  allowance: z
    .object({
      usedPercent: z.number().int().min(ALLOWANCE_NOTICE_PERCENT).max(100),
      /**
       * About how many more it pays for: traces from `/api/photo-trace` and
       * `/api/credits`, and questions on Standard from `/api/docs-ask`. 0: the
       * free amounts apply.
       */
      left: z.number().int().min(0),
      /** When it pays for one more than `left`. Absent: the pass ends before that. */
      moreAt: z.iso.datetime().optional(),
    })
    .optional(),
});
export type SupporterStatus = z.infer<typeof supporterSchema>;

/** The free AI traces of the asker, as `freeTraces` from `/api/photo-trace`. Absent for staff, who have no limit. */
export const freeTracesSchema = z.object({
  left: z.number().int().min(0),
  /** When the next one comes. Null while some are left. */
  backAt: z.iso.datetime().nullable(),
});
export type FreeTraces = z.infer<typeof freeTracesSchema>;
