import { z } from 'zod';

import { CHECK_LIMITS, checkFinding, formatCheckFinding } from './checks';

export const layoutScreen = z
  .object({
    /** The warnings that the grid and the bin panel show for the open layout. */
    findings: z.array(checkFinding).max(CHECK_LIMITS.FINDINGS),
  })
  .strict();
export type LayoutScreen = z.infer<typeof layoutScreen>;

export function formatLayoutScreen(screen: LayoutScreen): string[] {
  return [
    'What the layout editor shows now:',
    ...(screen.findings.length > 0
      ? screen.findings.map(formatCheckFinding)
      : [
          '- The grid, the bin panel, the layers panel and the drawer settings show no warnings for this layout.',
        ]),
  ];
}
