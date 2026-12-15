import { z } from 'zod';

import { DESIGN_SCREEN_LIMITS } from './designScreenLimits';

export { DESIGN_SCREEN_LIMITS };

const mm = z.number().min(0).max(1000);
const count = z.number().int().min(0).max(100_000);
const featureKey = z.string().max(DESIGN_SCREEN_LIMITS.KEY);

const captionDropped = z
  .object({
    code: z.literal('captionDropped'),
    /** A compartment index, or a row index when the label tabs span rows. */
    scope: z.enum(['compartment', 'row']),
    index: count,
    /** The tab is too short for one line at the smallest text size; otherwise the caption is too long for it. */
    tooShort: z.boolean(),
    /** The tab depth in mm at which the caption prints, when the build found one. */
    fitsAtDepthMm: mm.nullable(),
  })
  .strict();

const thinStrokes = z
  .object({
    code: z.literal('thinStrokes'),
    /** The narrowest stroke of the finest caption, in mm. */
    minStemMm: mm,
    /** The narrowest stroke that the nozzle prints cleanly, in mm. */
    printableStemMm: mm,
    /** The size that caption prints at, in mm. */
    fontSizeMm: mm,
    /** The caption fills its host, so a larger size does not fit there. */
    atRoom: z.boolean(),
  })
  .strict();

const platesNotPreviewed = z
  .object({ code: z.literal('platesNotPreviewed'), shown: count, total: count })
  .strict();

export const designWarning = z.discriminatedUnion('code', [
  captionDropped,
  thinStrokes,
  platesNotPreviewed,
]);
export type DesignWarning = z.infer<typeof designWarning>;

export const lockedFeature = z
  .object({
    feature: featureKey,
    /** Why the designer greys the control out, in the words of the panel. */
    reason: z.string().max(DESIGN_SCREEN_LIMITS.REASON),
    /** The features whose state turns it off. */
    blockedBy: z.array(featureKey).max(DESIGN_SCREEN_LIMITS.BLOCKERS),
    /** The settings turn it on, though the panel greys it out. */
    enabled: z.boolean(),
  })
  .strict();
export type LockedFeature = z.infer<typeof lockedFeature>;

export const designScreen = z
  .object({
    /** built: the preview shows the current settings. building: a build of them runs or waits. */
    build: z.enum(['built', 'building', 'failed']),
    failure: z
      .object({
        message: z.string().max(DESIGN_SCREEN_LIMITS.MESSAGE),
        /** The 3D engine did not load, so no setting causes the failure. */
        engine: z.boolean(),
      })
      .strict()
      .nullable(),
    /** The current build's warnings; none while a build runs. */
    warnings: z.array(designWarning).max(DESIGN_SCREEN_LIMITS.WARNINGS),
    /** Warnings left out of the list for size. */
    moreWarnings: count,
    locked: z.array(lockedFeature).max(DESIGN_SCREEN_LIMITS.LOCKED),
  })
  .strict();
export type DesignScreen = z.infer<typeof designScreen>;

const quote = (text: string): string => JSON.stringify(text);

function formatWarning(warning: DesignWarning): string {
  switch (warning.code) {
    case 'captionDropped': {
      const which =
        warning.scope === 'row'
          ? `label.rowTexts[${warning.index}]`
          : `compartments.compartmentTexts[${warning.index}]`;
      const why = warning.tooShort
        ? 'the tab is too short for one line at the smallest text size'
        : 'the caption is too long for its tab at the smallest text size';
      const fix =
        warning.fitsAtDepthMm === null
          ? ''
          : ` The label panel offers "Make tabs ${warning.fitsAtDepthMm}mm deep", which prints it.`;
      return `- The label caption in ${which} does not print: ${why}.${fix}`;
    }
    case 'thinStrokes': {
      const room = warning.atRoom
        ? ' The caption fills its host, so a larger size does not fit there.'
        : '';
      return `- Thin strokes: the finest caption prints at ${warning.fontSizeMm.toFixed(1)} mm with strokes ${warning.minStemMm.toFixed(2)} mm wide, under the ${warning.printableStemMm.toFixed(2)} mm that the nozzle prints cleanly.${room}`;
    }
    case 'platesNotPreviewed':
      return `- The preview shows ${warning.shown} of ${warning.total} label plates. The export prints all of them.`;
  }
}

/** The lines of the design read that say what the designer shows. */
export function formatDesignScreen(screen: DesignScreen): string[] {
  const lines = ['What the bin designer shows now:'];
  if (screen.build === 'failed') {
    const { failure } = screen;
    const message = failure === null ? '' : ` with the message ${quote(failure.message)}`;
    const cause = failure?.engine ? ' The 3D engine did not load, so no setting causes it.' : '';
    lines.push(`- The build failed${message}.${cause}`);
  } else if (screen.build === 'building') {
    lines.push(
      '- A build of the current settings runs, so its warnings are not known yet. Read again after it ends.'
    );
  } else {
    lines.push('- The preview shows the current settings.');
  }
  lines.push(...screen.warnings.map(formatWarning));
  if (screen.moreWarnings > 0) lines.push(`- ${screen.moreWarnings} more warnings.`);
  if (screen.build === 'built' && screen.warnings.length === 0) {
    lines.push('- The build gives no warnings.');
  }
  for (const locked of screen.locked) {
    const state = locked.enabled ? 'on in the settings' : 'off';
    const by = locked.blockedBy.length > 0 ? ` Turned off by: ${locked.blockedBy.join(', ')}.` : '';
    lines.push(`- Greyed out: ${locked.feature} (${state}), because ${quote(locked.reason)}.${by}`);
  }
  return lines;
}
