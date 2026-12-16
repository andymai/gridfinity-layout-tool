import { z } from 'zod';

import { CHECK_LIMITS, checkFinding, formatCheckFinding } from './checks';

export const cutoutScreen = z
  .object({
    /** The board's warnings for the pockets on the bin's floor. */
    findings: z.array(checkFinding).max(CHECK_LIMITS.FINDINGS),
    /** Hidden pockets past the floor: the board counts them in its warning, but the print cuts none. */
    hiddenOffBoard: z.number().int().min(0).max(100_000),
  })
  .strict();
export type CutoutScreen = z.infer<typeof cutoutScreen>;

export function formatCutoutScreen(screen: CutoutScreen): string[] {
  const lines = ['What the cutout editor shows now:', ...screen.findings.map(formatCheckFinding)];
  if (screen.hiddenOffBoard > 0) {
    const n = screen.hiddenOffBoard;
    lines.push(
      `- The board's count of pockets off the floor also includes ${n} hidden ${n === 1 ? 'pocket' : 'pockets'}, which the print does not cut.`
    );
  }
  if (screen.findings.length === 0 && screen.hiddenOffBoard === 0) {
    lines.push('- The board shows no warnings for these pockets.');
  }
  return lines;
}
