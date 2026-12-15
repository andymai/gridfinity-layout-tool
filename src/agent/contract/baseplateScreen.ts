import { z } from 'zod';

import { CHECK_LIMITS, checkFinding, formatCheckFinding } from './checks';
import { DESIGN_SCREEN_LIMITS } from './designScreenLimits';

export const baseplateScreen = z
  .object({
    /**
     * built: the preview shows the layout's settings. building: a build of them
     * runs. proposal: the page previews a change from Ask AI that the reader has
     * not applied, so the plate on screen is not of these settings.
     */
    build: z.enum(['built', 'building', 'failed', 'proposal']),
    failure: z
      .object({
        message: z.string().max(DESIGN_SCREEN_LIMITS.MESSAGE),
        /** The 3D engine did not load, so no setting causes the failure. */
        engine: z.boolean(),
      })
      .strict()
      .nullable(),
    /** The panel's warnings and the page's checks, on the layout's own settings. */
    findings: z.array(checkFinding).max(CHECK_LIMITS.FINDINGS),
  })
  .strict();
export type BaseplateScreen = z.infer<typeof baseplateScreen>;

export function formatBaseplateScreen(screen: BaseplateScreen): string[] {
  const lines = ['What the baseplate tool shows now:'];
  if (screen.build === 'failed') {
    const { failure } = screen;
    const message = failure === null ? '' : ` with the message ${JSON.stringify(failure.message)}`;
    const cause = failure?.engine ? ' The 3D engine did not load, so no setting causes it.' : '';
    lines.push(`- The build failed${message}.${cause}`);
  } else if (screen.build === 'building') {
    lines.push('- A build of the current settings runs.');
  } else if (screen.build === 'proposal') {
    lines.push(
      '- The plate on screen previews a proposed change that the reader has not applied. The lines below are of the settings above.'
    );
  } else {
    lines.push('- The preview shows the current settings.');
  }
  lines.push(...screen.findings.map(formatCheckFinding));
  if (screen.findings.length === 0) lines.push('- The panel shows no warnings for these settings.');
  return lines;
}
