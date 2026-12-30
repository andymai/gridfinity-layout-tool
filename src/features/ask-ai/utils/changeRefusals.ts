import {
  CREATE_BIN_DESIGNS,
  MANAGE_ITEM,
  OPEN_COPY_SETTINGS,
  OPEN_EXPORT,
  PROPOSE_APPEARANCE_CHANGES,
  PROPOSE_BASEPLATE_CHANGES,
  PROPOSE_CHANGES,
  PROPOSE_CUTOUT_CHANGES,
  PROPOSE_DESIGN_CHANGES,
  RENAME_ITEM,
  SEND_REPORT,
} from '@/agent/contract';
import type {
  CreateBinDesignsData,
  ManageItemData,
  OpenCopySettingsData,
  OpenExportData,
  ProposeAppearanceChangesData,
  ProposeBaseplateChangesData,
  ProposeChangesData,
  ProposeCutoutChangesData,
  ProposeDesignChangesData,
  RenameItemData,
  SendReportData,
} from '@/agent/contract';
import { SEVERAL_SETS } from '@/agent/reader/changes';
import { SEVERAL_BASEPLATE_SETS } from './baseplateCalls';

const MIXED =
  'The layout, the baseplate and the bin design each take their changes in a card of their own, in their own tool. Propose one of them now, and the others in later answers.';
const MIXED_LAYOUT_SETS: ProposeChangesData = { outcome: 'refused', change: null, reason: MIXED };
const MIXED_BASEPLATE_SETS: ProposeBaseplateChangesData = {
  outcome: 'refused',
  path: null,
  reason: MIXED,
};
const MIXED_DESIGN_SETS: ProposeDesignChangesData = {
  outcome: 'refused',
  path: null,
  reason: MIXED,
};
const MIXED_APPEARANCE_SETS: ProposeAppearanceChangesData = {
  outcome: 'refused',
  path: null,
  reason:
    'Appearance changes take a card of their own, with no layout, baseplate or design change in the same request. Propose one of them now, and the other in a later answer.',
};
const SEVERAL_APPEARANCE_SETS: ProposeAppearanceChangesData = {
  outcome: 'refused',
  path: null,
  reason: 'The app takes one set of appearance changes at a time. Put every change in one call.',
};
const SEVERAL_DESIGN_SETS: ProposeDesignChangesData = {
  outcome: 'refused',
  path: null,
  reason: 'The app takes one set of design changes at a time. Put every change in one call.',
};
const SEVERAL_CUTOUT_SETS: ProposeCutoutChangesData = {
  outcome: 'refused',
  path: null,
  reason: 'The app takes one set of pocket changes at a time. Put every change in one call.',
};
const MIXED_CUTOUT_SETS: ProposeCutoutChangesData = {
  outcome: 'refused',
  path: null,
  reason:
    'Pocket changes go alone, with no layout, baseplate or other design change in the same request: each tool takes its own card. Send the pocket changes in a later request.',
};

const MIXED_RENAMES: RenameItemData = {
  outcome: 'refused',
  reason:
    'A rename takes a card of its own, with no other change in the same request. Propose one of them now, and the other in a later answer.',
};
const SEVERAL_RENAMES: RenameItemData = {
  outcome: 'refused',
  reason:
    'The app takes one rename card at a time. Put every rename in one rename_item call, with more for the other items. Past the most items in one call, send the first ones now and offer the rest in a later answer.',
};

const MIXED_ITEMS: ManageItemData = {
  outcome: 'refused',
  reason:
    'A new, copied, opened or deleted item takes a card of its own, with no other change in the same request. Propose it now, and the change after the reader applies it.',
};
const SEVERAL_ITEMS: ManageItemData = {
  outcome: 'refused',
  reason:
    'The app takes one manage_item card at a time. Put every delete in one call, with more for the other items. Propose any other action now, and the next after the reader applies it.',
};

const MIXED_BIN_DESIGNS: CreateBinDesignsData = {
  outcome: 'refused',
  reason:
    'The new designs take a card of their own, with no other change in the same request. Propose one of them now, and the other after the reader applies it.',
};
const SEVERAL_BIN_DESIGNS: CreateBinDesignsData = {
  outcome: 'refused',
  reason:
    'One create_bin_designs call makes every design that the open layout lacks. Call it once.',
};

const MIXED_REPORTS: SendReportData = {
  outcome: 'refused',
  reason:
    'A report takes a card of its own, with no change in the same request. Propose the change now, and offer the report in a later answer.',
};
const SEVERAL_REPORTS: SendReportData = {
  outcome: 'refused',
  reason: 'The app sends one report at a time. Put it all in one text, or offer the next later.',
};

const MIXED_EXPORTS: OpenExportData = {
  outcome: 'refused',
  reason:
    'An export takes a card of its own, with no change in the same request. Propose the change now, and the export in a later answer, after the reader applies it.',
};
const SEVERAL_EXPORTS: OpenExportData = {
  outcome: 'refused',
  reason:
    'The app opens one export window at a time. Propose one export now, and the next in a later answer.',
};
const MIXED_COPIES: OpenCopySettingsData = {
  outcome: 'refused',
  reason:
    'A copy of settings takes a card of its own, with no change in the same request. Propose the change now, and the copy in a later answer, after the reader applies it.',
};
const SEVERAL_COPIES: OpenCopySettingsData = {
  outcome: 'refused',
  reason:
    'The app opens one Copy settings window at a time. Propose one copy now, and the next in a later answer.',
};

export const PREPARE_FAILED =
  'The app had an error while it prepared this change, so it shows no card and nothing changed. The bin designer is on screen, so do not ask the reader to open a design. Tell the reader that the app could not prepare the change, and give the steps to make it in the panel.';
/** As `PREPARE_FAILED`, for the tools that can throw with any part of the app on screen. */
export const PREPARE_FAILED_GENERAL =
  'The app had an error while it prepared this card, so it shows no card and nothing changed. The error is in the app, so do not ask the reader to open another layout or design, and do not propose it again in this answer. Tell the reader that the app could not prepare it, and give the steps to do it by hand in the app.';

/** Both texts tell the model what to say, so the reader never sees one. */
export const isPrepareFailure = (reason: unknown): boolean =>
  reason === PREPARE_FAILED || reason === PREPARE_FAILED_GENERAL;

/** The tools whose calls are changes. One card applies one set of one of them, in one tool. */
export const CHANGE_TOOLS = [
  PROPOSE_CHANGES,
  PROPOSE_APPEARANCE_CHANGES,
  PROPOSE_BASEPLATE_CHANGES,
  PROPOSE_DESIGN_CHANGES,
  PROPOSE_CUTOUT_CHANGES,
  RENAME_ITEM,
  MANAGE_ITEM,
  CREATE_BIN_DESIGNS,
  SEND_REPORT,
  OPEN_EXPORT,
  OPEN_COPY_SETTINGS,
] as const;
export type ChangeTool = (typeof CHANGE_TOOLS)[number];

export const isChangeTool = (name: string): name is ChangeTool =>
  (CHANGE_TOOLS as readonly string[]).includes(name);

/** For each change tool: its refusal beside a change of another tool, and its refusal of a second set. */
export const CHANGE_REFUSALS: Readonly<Record<ChangeTool, readonly [object, object]>> = {
  [PROPOSE_CHANGES]: [MIXED_LAYOUT_SETS, SEVERAL_SETS],
  [PROPOSE_APPEARANCE_CHANGES]: [MIXED_APPEARANCE_SETS, SEVERAL_APPEARANCE_SETS],
  [PROPOSE_BASEPLATE_CHANGES]: [MIXED_BASEPLATE_SETS, SEVERAL_BASEPLATE_SETS],
  [PROPOSE_DESIGN_CHANGES]: [MIXED_DESIGN_SETS, SEVERAL_DESIGN_SETS],
  [PROPOSE_CUTOUT_CHANGES]: [MIXED_CUTOUT_SETS, SEVERAL_CUTOUT_SETS],
  [RENAME_ITEM]: [MIXED_RENAMES, SEVERAL_RENAMES],
  [MANAGE_ITEM]: [MIXED_ITEMS, SEVERAL_ITEMS],
  [CREATE_BIN_DESIGNS]: [MIXED_BIN_DESIGNS, SEVERAL_BIN_DESIGNS],
  [SEND_REPORT]: [MIXED_REPORTS, SEVERAL_REPORTS],
  [OPEN_EXPORT]: [MIXED_EXPORTS, SEVERAL_EXPORTS],
  [OPEN_COPY_SETTINGS]: [MIXED_COPIES, SEVERAL_COPIES],
};

/**
 * The refusal of a change whose preparation threw. Only the designer's adapter
 * prepares design and pocket changes, so the bin designer is on screen for those.
 */
export function prepareFailure(tool: ChangeTool): { readonly reason: string } {
  const inDesigner = tool === PROPOSE_DESIGN_CHANGES || tool === PROPOSE_CUTOUT_CHANGES;
  // The other refusals have the shape of the tool's schema, which can need a null `path` or `change`.
  const [refusal] = CHANGE_REFUSALS[tool];
  return { ...refusal, reason: inDesigner ? PREPARE_FAILED : PREPARE_FAILED_GENERAL };
}
