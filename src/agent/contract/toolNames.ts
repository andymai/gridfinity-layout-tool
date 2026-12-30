/**
 * The names of the change tools. The panels load this file without the tools'
 * schemas, so it must import nothing.
 */
export const PROPOSE_CHANGES = 'propose_changes';
export const PROPOSE_APPEARANCE_CHANGES = 'propose_appearance_changes';
export const PROPOSE_BASEPLATE_CHANGES = 'propose_baseplate_changes';
export const PROPOSE_DESIGN_CHANGES = 'propose_design_changes';
export const PROPOSE_CUTOUT_CHANGES = 'propose_cutout_changes';
export const RENAME_ITEM = 'rename_item';
export const MANAGE_ITEM = 'manage_item';
export const CREATE_BIN_DESIGNS = 'create_bin_designs';
export const SEND_REPORT = 'send_report';
export const OPEN_EXPORT = 'open_export';
export const OPEN_COPY_SETTINGS = 'open_copy_settings';

/** The tools whose calls are changes. One card applies one set of one of them, in one tool. */
export const CHANGE_TOOL_NAMES = [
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
export type ChangeToolName = (typeof CHANGE_TOOL_NAMES)[number];
