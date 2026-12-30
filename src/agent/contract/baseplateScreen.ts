import { z } from 'zod';

import { CHECK_LIMITS, checkFinding, formatCheckFinding } from './checks';
import { DESIGN_SCREEN_LIMITS } from './designScreenLimits';

const mm = z.number().min(0).max(100_000);
const area = z.tuple([mm, mm]);

const selectedPlatePart = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('grid'), sizeMm: area }).strict(),
  z
    .object({
      kind: z.literal('padding'),
      side: z.enum(['front', 'back', 'left', 'right']),
      sizeMm: z.tuple([mm]),
    })
    .strict(),
  z
    .object({ kind: z.literal('piece'), label: z.string().regex(/^.\d{1,3}$/), sizeMm: area })
    .strict(),
]);
export type SelectedPlatePart = z.infer<typeof selectedPlatePart>;

export const baseplateScreen = z
  .object({
    /** The build of the plate on screen: the layout's settings, or the proposal's when `proposal`. */
    build: z.enum(['built', 'building', 'failed']),
    /** The page previews a change from Ask AI that the reader has not applied. */
    proposal: z.boolean(),
    failure: z
      .object({
        message: z.string().max(DESIGN_SCREEN_LIMITS.MESSAGE),
        /** The 3D engine did not load, so no setting causes the failure. */
        engine: z.boolean(),
        /** The page kept the plate that was on screen: a draft of these settings or an earlier build. */
        keptPlate: z.boolean(),
      })
      .strict()
      .nullable(),
    /** The panel's warnings and the page's checks, on the layout's own settings. */
    findings: z.array(checkFinding).max(CHECK_LIMITS.FINDINGS),
    selected: selectedPlatePart.optional(),
  })
  .strict();
export type BaseplateScreen = z.infer<typeof baseplateScreen>;

function partWords(part: SelectedPlatePart): string {
  const size = `${part.sizeMm.join(' x ')} mm`;
  switch (part.kind) {
    case 'grid':
      return `the grid, ${size}`;
    case 'padding':
      return `the ${part.side} padding, ${size}`;
    case 'piece':
      return `piece ${part.label}, ${size}`;
  }
}

export function formatBaseplateScreen(screen: BaseplateScreen): string[] {
  const lines = ['What the baseplate tool shows now:'];
  const subject = screen.proposal ? "The proposed change's build" : 'The build';
  if (screen.proposal) {
    lines.push(
      '- The plate on screen previews a proposed change that the reader has not applied. The warnings below are of the settings above.'
    );
  }
  if (screen.build === 'failed') {
    const { failure } = screen;
    const message = failure === null ? '' : ` with the message ${JSON.stringify(failure.message)}`;
    const cause = failure?.engine ? ' The 3D engine did not load, so no setting causes it.' : '';
    const kept = failure?.keptPlate
      ? ' The plate on screen is the one shown before the failure: a draft of these settings or an earlier build.'
      : '';
    lines.push(`- ${subject} failed${message}.${cause}${kept}`);
  } else if (screen.build === 'building') {
    lines.push(
      screen.proposal
        ? "- The proposed change's build runs."
        : '- A build of the current settings runs.'
    );
  } else if (!screen.proposal) {
    lines.push('- The preview shows the current settings.');
  }
  lines.push(...screen.findings.map(formatCheckFinding));
  if (screen.findings.length === 0) lines.push('- The panel shows no warnings for these settings.');
  if (screen.selected !== undefined) {
    lines.push(`- The reader selected this part of the plate: ${partWords(screen.selected)}.`);
  }
  return lines;
}
