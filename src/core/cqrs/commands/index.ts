/**
 * Command Types & Factory
 *
 * Re-exports all command types and provides a factory for creating commands
 * with auto-generated metadata.
 */

import { commandId, correlationId } from '../types';
import type { CommandId, CommandMeta, CommandSource, CorrelationId } from '../types';

// Re-export domain command types
export type {
  BinCommand,
  AddBinCommand,
  UpdateBinCommand,
  DeleteBinCommand,
  DeleteBinsCommand,
  DuplicateBinCommand,
  MoveBinToStagingCommand,
  MoveBinsToStagingCommand,
  RestoreBinsFromStagingCommand,
  MoveBinFromStagingCommand,
  FillLayerCommand,
  FillLayerGapsCommand,
  ExpandBinsToFitCommand,
  ClearLayerCommand,
} from './binCommands';

export type {
  LayerCommand,
  AddLayerCommand,
  UpdateLayerCommand,
  DeleteLayerCommand,
  ReorderLayersCommand,
} from './layerCommands';

export type {
  CategoryCommand,
  AddCategoryCommand,
  UpdateCategoryCommand,
  DeleteCategoryCommand,
} from './categoryCommands';

export type {
  DrawerCommand,
  UpdateDrawerCommand,
  UpdateDrawerPayload,
  SetNameCommand,
  SetPrintBedSizeCommand,
  SetGridUnitMmCommand,
  SetHeightUnitMmCommand,
  SetBaseplateParamsCommand,
  SetActiveBaseplateCommand,
  ApplyChangeSetCommand,
} from './drawerCommands';

export type {
  LibraryCommand,
  CreateEntryCommand,
  DeleteEntryCommand,
  DuplicateEntryCommand,
  SwitchActiveCommand,
  UpdateEntryCommand,
  SetAuthorNameCommand,
  SetCloudShareCommand,
  ClearCloudShareCommand,
  RenameEntryCommand,
  ImportLayoutCommand,
} from './libraryCommands';

export type { DesignerCommand, DesignerSaveCommand } from './designerCommands';

export type { RestoreCommand, RestoreLayoutCommand, SelectionSnapshot } from './restoreCommands';

// ui.* PostHog analytics events flow through trackEvent() in
// `@/shared/analytics/posthog` directly — they're not CQRS commands
// (no aggregate, no apply, no undo).

import type { BinCommand } from './binCommands';
import type { LayerCommand } from './layerCommands';
import type { CategoryCommand } from './categoryCommands';
import type { DrawerCommand } from './drawerCommands';
import type { LibraryCommand } from './libraryCommands';
import type { DesignerCommand } from './designerCommands';
import type { RestoreCommand } from './restoreCommands';

export type Command =
  | BinCommand
  | LayerCommand
  | CategoryCommand
  | DrawerCommand
  | LibraryCommand
  | DesignerCommand
  | RestoreCommand;

/** All possible command type strings, derived from the Command union */
export type CommandType = Command['type'];
let commandCounter = 0;
let correlationCounter = 0;

function generateCommandId(): CommandId {
  return commandId(`cmd_${Date.now()}_${++commandCounter}`);
}

function generateCorrelationId(): CorrelationId {
  return correlationId(`cor_${Date.now()}_${++correlationCounter}`);
}
/**
 * Create a command with auto-generated metadata.
 *
 * @example
 * ```ts
 * const cmd = createCommand('bin.add', { layerId, x: 0, y: 0, width: 1, depth: 1, ... });
 * commandBus.dispatch(cmd);
 * ```
 */
export function createCommand<TType extends CommandType>(
  type: TType,
  payload: Extract<Command, { type: TType }>['payload'],
  options?: { source?: CommandSource; correlationId?: CorrelationId }
): Extract<Command, { type: TType }> {
  const meta: CommandMeta = {
    id: generateCommandId(),
    timestamp: Date.now(),
    correlationId: options?.correlationId ?? generateCorrelationId(),
    source: options?.source ?? 'user',
  };

  return { type, payload, meta } as Extract<Command, { type: TType }>;
}
