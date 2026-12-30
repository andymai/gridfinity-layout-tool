import type { PassedChange, PreparedCall } from '@/agent/client/session';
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
} from '@/agent/contract/toolNames';
import type { AppearanceCallData } from './appearanceCalls';
import type { AskAiMode } from './askAiMode';
import type { BaseplateCallData } from './baseplateCalls';
import type { BinDesignsCallData } from './binDesignCalls';
import { isChangeTool } from './changeRefusals';
import type { ChangeTool } from './changeRefusals';
import type { CopySettingsCallData } from './copySettingsCalls';
import type { DeleteCallData } from './deleteCalls';
import type { DesignCallData } from './designCalls';
import { exportToolOf } from './exportCalls';
import type { ExportCallData } from './exportCalls';
import type { ManageCallData } from './manageCalls';
import type { RenameCallData } from './renameCalls';
import type { ReportCallData } from './reportCalls';

type NamedCardData =
  | AppearanceCallData
  | BaseplateCallData
  | BinDesignsCallData
  | CopySettingsCallData
  | DeleteCallData
  | DesignCallData
  | ExportCallData
  | ManageCallData
  | RenameCallData
  | ReportCallData;

export type CardKind = 'layout' | NamedCardData['tool'];

interface CardKindRow {
  /** The tool that the change applies in. 'any': it belongs to no tool, so each one applies it. */
  readonly tool: AskAiMode | 'any' | ((call: PreparedCall) => AskAiMode);
  /** Where the change shows while its card waits. Null: nowhere. */
  readonly preview: AskAiMode | 'appearance' | null;
  /** The text key for a change that the reader did not take. */
  readonly declinedLabel: string;
}

export const CARD_KINDS: Readonly<Record<CardKind, CardKindRow>> = {
  layout: { tool: 'layout', preview: 'layout', declinedLabel: 'askAi.step.notApplied' },
  baseplate: { tool: 'baseplate', preview: 'baseplate', declinedLabel: 'askAi.step.notApplied' },
  design: { tool: 'designer', preview: 'designer', declinedLabel: 'askAi.step.notApplied' },
  appearance: { tool: 'any', preview: 'appearance', declinedLabel: 'askAi.step.notApplied' },
  rename: { tool: 'any', preview: null, declinedLabel: 'askAi.step.notApplied' },
  items: { tool: 'any', preview: null, declinedLabel: 'askAi.step.notApplied' },
  delete: { tool: 'any', preview: null, declinedLabel: 'askAi.step.notApplied' },
  binDesigns: { tool: 'any', preview: null, declinedLabel: 'askAi.step.notApplied' },
  report: { tool: 'any', preview: null, declinedLabel: 'askAi.report.notSent' },
  export: { tool: exportToolOf, preview: null, declinedLabel: 'askAi.step.notOpened' },
  copySettings: { tool: 'designer', preview: null, declinedLabel: 'askAi.step.notOpened' },
};

const KIND_OF_TOOL: Readonly<Record<ChangeTool, CardKind>> = {
  [PROPOSE_CHANGES]: 'layout',
  [PROPOSE_APPEARANCE_CHANGES]: 'appearance',
  [PROPOSE_BASEPLATE_CHANGES]: 'baseplate',
  [PROPOSE_DESIGN_CHANGES]: 'design',
  [PROPOSE_CUTOUT_CHANGES]: 'design',
  [RENAME_ITEM]: 'rename',
  [MANAGE_ITEM]: 'items',
  [CREATE_BIN_DESIGNS]: 'binDesigns',
  [SEND_REPORT]: 'report',
  [OPEN_EXPORT]: 'export',
  [OPEN_COPY_SETTINGS]: 'copySettings',
};

/** The kind of a change's card. Only the data of a layout change names no tool. */
export function cardKindOf({ data }: Pick<PreparedCall, 'data'>): CardKind {
  const tool = (data as Partial<NamedCardData> | null)?.tool;
  return tool === undefined ? 'layout' : tool;
}

export function cardToolOf(call: PreparedCall): AskAiMode | 'any' {
  const { tool } = CARD_KINDS[cardKindOf(call)];
  return typeof tool === 'function' ? tool(call) : tool;
}

/** A passed change can hold no data, and then the name of its tool gives the kind. */
export const passedKindOf = ({ call, data }: Pick<PassedChange, 'call' | 'data'>): CardKind =>
  data === null && isChangeTool(call.name) ? KIND_OF_TOOL[call.name] : cardKindOf({ data });
