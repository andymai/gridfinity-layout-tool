import { z } from 'zod';
import { settingChange } from './baseplateChanges';
import { POCKET_SHAPES } from './cutoutReader';
import { cutoutChange, PROPOSE_CUTOUT_CHANGES } from './cutoutChanges';
import { PROPOSE_DESIGN_CHANGES } from './designChanges';

/**
 * The app door's read of what breaks the build of the open design: the bin
 * designer's Find the cause search, run in the reader's browser, with the
 * change that its button would make.
 */
export const FIND_BUILD_CAUSE = 'find_build_cause';

/** The features that the search turns off, with the bin designer panel's name for each. */
export const BUILD_FEATURE_NAMES = {
  lid: 'Lid',
  slide: 'Sliding tray',
  slant: 'Slant',
  overhang: 'Overhang',
  interiorFillet: 'Interior fillet',
  wallPattern: 'Wall pattern',
  floorPattern: 'Floor pattern',
  handles: 'Handles',
  wallCutouts: 'Wall cutouts',
  scoop: 'Finger scoop',
  labelTabs: 'Label tabs',
  pullTab: 'Pull tab',
  knifeRest: 'Handle rest',
  wallLabelSlots: 'Label slots',
  detachableFeet: 'Detachable feet',
  lightweight: 'Lightweight floor',
} as const;
export type BuildFeatureName = keyof typeof BUILD_FEATURE_NAMES;

export const BUILD_CAUSE_LIMITS = {
  /** Under the server's 15 minutes for an answer to a browser call. */
  SEARCH_MINUTES: 10,
  NAME: 64,
  MESSAGE: 400,
  /** The most settings that one feature's fix writes. */
  CHANGES: 8,
} as const;

export const findBuildCauseInput = z.object({}).strict();

const FEATURE_IDS = Object.keys(BUILD_FEATURE_NAMES) as [BuildFeatureName, ...BuildFeatureName[]];
const name = z.string().max(BUILD_CAUSE_LIMITS.NAME);
const failure = z.string().max(BUILD_CAUSE_LIMITS.MESSAGE).nullable();

const culprit = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('feature'), id: z.enum(FEATURE_IDS) }).strict(),
  z
    .object({
      kind: z.literal('pocket'),
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
      shape: z.enum(POCKET_SHAPES),
      label: z.string().max(BUILD_CAUSE_LIMITS.NAME),
    })
    .strict(),
]);

const fix = z.discriminatedUnion('tool', [
  z
    .object({
      tool: z.literal(PROPOSE_DESIGN_CHANGES),
      set: z.array(settingChange).min(1).max(BUILD_CAUSE_LIMITS.CHANGES),
    })
    .strict(),
  z
    .object({ tool: z.literal(PROPOSE_CUTOUT_CHANGES), set: z.array(cutoutChange).length(1) })
    .strict(),
]);
export type BuildCauseFix = z.infer<typeof fix>;

export const findBuildCauseData = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('noDesign') }).strict(),
  z
    .object({ outcome: z.literal('stopped'), design: name, why: z.enum(['changed', 'timeLimit']) })
    .strict(),
  z.object({ outcome: z.literal('builds'), design: name }).strict(),
  z.object({ outcome: z.literal('base'), design: name, failure }).strict(),
  z.object({ outcome: z.literal('none'), design: name, failure }).strict(),
  z.object({ outcome: z.literal('culprit'), design: name, failure, culprit, fix }).strict(),
]);
export type FindBuildCauseData = z.infer<typeof findBuildCauseData>;

const quote = (text: string): string => JSON.stringify(text);

function failed(design: string, message: string | null): string {
  const said = message === null || message === '' ? '' : ` with the message ${quote(message)}`;
  return `The build of the design ${quote(design)} failed${said}.`;
}

function culpritText(data: Extract<FindBuildCauseData, { outcome: 'culprit' }>): string {
  const { culprit: found, fix: change } = data;
  const call = `${change.tool} with${change.tool === PROPOSE_DESIGN_CHANGES ? ' target open and' : ''} set ${JSON.stringify(change.set)}`;
  if (found.kind === 'feature') {
    const named = BUILD_FEATURE_NAMES[found.id];
    return `It builds with ${named} off, so ${named} causes the failure. The fix that the bin designer's Find the cause offers is ${named} off: call ${call}.`;
  }
  const label = found.label === '' ? '' : ` ${quote(found.label)}`;
  return `It builds with the ${found.shape} pocket${label} (id ${quote(found.id)}) hidden, so that pocket causes the failure. The fix that the bin designer's Find the cause offers is to hide it: call ${call}. A hidden pocket stays in the design and cuts nothing, and the reader can show it again.`;
}

export function formatFindBuildCause(data: FindBuildCauseData): string {
  switch (data.outcome) {
    case 'noDesign':
      return 'No bin design is open in the bin designer, so there is no build to test.';
    case 'stopped':
      return data.why === 'changed'
        ? `The search on the design ${quote(data.design)} stopped: the design changed while it ran. Read the design again with read_my_design.`
        : `The search on the design ${quote(data.design)} stopped after ${BUILD_CAUSE_LIMITS.SEARCH_MINUTES} minutes with no answer. Find the cause under the failed build in the bin designer runs the same search with no time limit.`;
    case 'builds':
      return `The design ${quote(data.design)} builds as it is now, so no setting causes the failure that the reader saw. Retry under the failed build in the bin designer shows the bin.`;
    case 'base':
      return `${failed(data.design, data.failure)} It still fails with every feature and pocket that the search turns off, off. The cause is in another setting, such as the size, the walls or the dividers, and no single change that the search knows fixes it.`;
    case 'none':
      return `${failed(data.design, data.failure)} It builds with every feature and pocket that the search turns off, off, but it still fails with any one of them off. Two or more of them fail together, so no single change fixes it.`;
    case 'culprit':
      return `${failed(data.design, data.failure)} ${culpritText(data)} The reader applies it with one click, and one Undo reverts it.`;
  }
}
