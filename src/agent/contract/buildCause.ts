import { z } from 'zod';
import { settingChange } from './baseplateChanges';
import { POCKET_SHAPES } from './cutoutReader';
import { cutoutChange, POCKET_ID, PROPOSE_CUTOUT_CHANGES } from './cutoutChanges';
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
  lowFront: 'Low front',
  overhang: 'Overhang',
  interiorFillet: 'Interior fillet',
  wallPattern: 'Wall pattern',
  wallTexture: 'Wall texture',
  floorPattern: 'Floor pattern',
  floorTexture: 'Floor texture',
  lidTexture: 'Lid texture',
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
      /** Null for an id that the pocket tools cannot name. */
      id: z.string().regex(POCKET_ID).nullable(),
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
  // No change tool applies it: a variant's parent sets its settings, or the
  // pocket tools cannot name the pocket.
  z.object({ tool: z.literal('none'), why: z.enum(['variant', 'pocketId']) }).strict(),
]);
export type BuildCauseFix = z.infer<typeof fix>;

export const findBuildCauseData = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('noDesign') }).strict(),
  z
    .object({
      outcome: z.literal('stopped'),
      design: name,
      why: z.enum(['changed', 'closed', 'timeLimit']),
    })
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
  const named = found.kind === 'feature' ? BUILD_FEATURE_NAMES[found.id] : '';
  const label = found.kind === 'pocket' && found.label !== '' ? ` ${quote(found.label)}` : '';
  const id = found.kind === 'pocket' && found.id !== null ? ` (id ${quote(found.id)})` : '';
  const cause =
    found.kind === 'feature'
      ? `It builds with ${named} off, so turning ${named} off fixes the build.`
      : `It builds with the ${found.shape} pocket${label}${id} hidden, so hiding that pocket fixes the build.`;
  if (change.tool === 'none') {
    return change.why === 'variant'
      ? `${cause} The design is a variant of another design, which sets its settings, so the change tools refuse a change to it, and Find the cause offers no fix here. The fix goes on the parent design.`
      : `${cause} Its id is one that propose_cutout_changes cannot name. The reader hides it with Find the cause under the failed build in the bin designer.`;
  }
  const call = `${change.tool} with${change.tool === PROPOSE_DESIGN_CHANGES ? ' target open and' : ''} set ${JSON.stringify(change.set)}`;
  const offer =
    found.kind === 'feature'
      ? `The fix that the bin designer's Find the cause offers is ${named} off: call ${call}.`
      : `The fix that the bin designer's Find the cause offers is to hide it: call ${call}. A hidden pocket stays in the design and cuts nothing, and the reader can show it again.`;
  return `${cause} ${offer} The reader applies it with one click, and one Undo reverts it.`;
}

export function formatFindBuildCause(data: FindBuildCauseData): string {
  switch (data.outcome) {
    case 'noDesign':
      return 'No bin design is open in the bin designer, so there is no build to test.';
    case 'stopped':
      if (data.why === 'changed') {
        return `The search on the design ${quote(data.design)} stopped: the design changed while it ran. Read the design again with read_my_design.`;
      }
      if (data.why === 'closed') {
        return `The search on the design ${quote(data.design)} stopped: the bin designer closed while it ran. It runs only while the design is open in the bin designer.`;
      }
      return `The search on the design ${quote(data.design)} stopped after ${BUILD_CAUSE_LIMITS.SEARCH_MINUTES} minutes with no answer. Find the cause under the failed build in the bin designer runs the same search with no time limit.`;
    case 'builds':
      return `The design ${quote(data.design)} builds as it is now, so no setting causes the failure that the reader saw. Retry under the failed build in the bin designer shows the bin.`;
    case 'base':
      return `${failed(data.design, data.failure)} It still fails with every feature and pocket that the search turns off, off, so turning them off does not fix it. Look for the cause in another setting, such as the size, the walls or the dividers.`;
    case 'none':
      return `${failed(data.design, data.failure)} It builds with every feature and pocket that the search turns off, off, but it still fails with any one of them off. So no single removal fixes the build. Two or more of them can each break it, or they break it only together. The search did not try two of them off together, or a change to another setting, such as the size or the walls.`;
    case 'culprit':
      return `${failed(data.design, data.failure)} ${culpritText(data)}`;
  }
}
