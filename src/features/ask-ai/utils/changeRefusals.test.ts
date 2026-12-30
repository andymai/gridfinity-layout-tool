import { describe, expect, it } from 'vitest';
import {
  createBinDesignsData,
  manageItemData,
  openCopySettingsData,
  openExportData,
  proposeAppearanceChangesData,
  proposeBaseplateChangesData,
  proposeChangesData,
  proposeCutoutChangesData,
  proposeDesignChangesData,
  renameItemData,
  sendReportData,
} from '@/agent/contract';
import {
  CHANGE_TOOLS,
  PREPARE_FAILED,
  PREPARE_FAILED_GENERAL,
  isChangeTool,
  isPrepareFailure,
  prepareFailure,
} from './changeRefusals';

const SCHEMAS = {
  propose_changes: proposeChangesData,
  propose_appearance_changes: proposeAppearanceChangesData,
  propose_baseplate_changes: proposeBaseplateChangesData,
  propose_design_changes: proposeDesignChangesData,
  propose_cutout_changes: proposeCutoutChangesData,
  rename_item: renameItemData,
  manage_item: manageItemData,
  create_bin_designs: createBinDesignsData,
  send_report: sendReportData,
  open_export: openExportData,
  open_copy_settings: openCopySettingsData,
} satisfies Record<(typeof CHANGE_TOOLS)[number], unknown>;

describe('the refusal of a change that the app failed to prepare', () => {
  it.each(CHANGE_TOOLS)('passes the schema of %s, which the server checks', (tool) => {
    const refusal = prepareFailure(tool);
    expect(SCHEMAS[tool].parse(refusal)).toEqual(refusal);
  });

  it('names the bin designer only for the changes that it prepares', () => {
    const inDesigner = CHANGE_TOOLS.filter(
      (tool) => prepareFailure(tool).reason === PREPARE_FAILED
    );
    expect(inDesigner).toEqual(['propose_design_changes', 'propose_cutout_changes']);
    expect(PREPARE_FAILED_GENERAL).not.toMatch(/bin designer/i);
  });

  it('is known by either text, and by no other reason', () => {
    expect(isPrepareFailure(PREPARE_FAILED)).toBe(true);
    expect(isPrepareFailure(PREPARE_FAILED_GENERAL)).toBe(true);
    expect(isPrepareFailure('Two bins overlap.')).toBe(false);
    expect(isPrepareFailure(undefined)).toBe(false);
  });

  it('knows a change tool from a read', () => {
    expect(isChangeTool('rename_item')).toBe(true);
    expect(isChangeTool('read_my_layout')).toBe(false);
  });
});
