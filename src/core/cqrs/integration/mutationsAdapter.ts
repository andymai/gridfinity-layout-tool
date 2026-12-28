/**
 * CQRS Mutations Adapter — Strangler Fig Integration
 *
 * Implements the existing `Mutations` interface by dispatching commands
 * through the command bus instead of calling the store directly.
 * This is the key integration point for migrating to CQRS.
 */

import type { Mutations } from '@/shared/contexts/MutationsContext';
import type {
  Bin,
  BinUpdates,
  BinId,
  LayerId,
  CategoryId,
  Category,
  Layer,
  LayoutId,
  CloudShareInfo,
  StoredBaseplateParams,
  BaseplateDesignId,
  DrawerOutline,
} from '@/core/types';
import type { Result, ValidationError, LayoutError } from '@/core/result';
import { ok, err, isOk } from '@/core/result';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { createCommand } from '../commands';
import type { UpdateDrawerPayload } from '../commands/drawerCommands';
import type { ChangeSet } from '../changeSet/schema';
import type { CommandBus } from '../bus/commandBus';
import type { DomainEvent } from '../events';
import type { GridShiftChange } from '../events/drawerEvents';
import type { CommandResult } from '../types';

/**
 * Extract the value from a CommandResult, converting it to the expected
 * Result type that the Mutations interface requires.
 */
function extractResult<T, E = ValidationError | LayoutError>(
  cmdResult: CommandResult<unknown, DomainEvent>
): Result<T, E> {
  if (isOk(cmdResult)) {
    return ok(cmdResult.value.value as T);
  }
  return err(cmdResult.error as E);
}

/**
 * Create a Mutations implementation that routes through the CQRS command bus.
 */
export function createCqrsMutations(bus: CommandBus): Mutations {
  return {
    addBin(bin: Omit<Bin, 'id'>): Result<BinId, ValidationError> {
      const result = bus.dispatch(createCommand('bin.add', bin));
      return extractResult(result);
    },

    updateBin(id: BinId, updates: BinUpdates): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('bin.update', { id, updates }));
      return extractResult(result);
    },

    deleteBin(id: BinId): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('bin.delete', { id }));
      return extractResult(result);
    },

    deleteBins(ids: BinId[]): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('bin.deleteBatch', { ids }));
      return extractResult(result);
    },

    duplicateBin(id: BinId): Result<BinId, ValidationError | LayoutError> {
      const result = bus.dispatch(createCommand('bin.duplicate', { id }));
      return extractResult(result);
    },

    moveBinToStaging(id: BinId): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('bin.moveToStaging', { id }));
      return extractResult(result);
    },

    moveBinsToStaging(ids: BinId[]): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('bin.moveToStagingBatch', { ids }));
      return extractResult(result);
    },

    restoreBinsFromStaging(
      ids: BinId[],
      layerId: LayerId
    ): Result<number, ValidationError | LayoutError> {
      const result = bus.dispatch(createCommand('bin.restoreFromStaging', { ids, layerId }));
      return extractResult(result);
    },

    moveBinFromStaging(
      id: BinId,
      layerId: LayerId,
      x: number,
      y: number
    ): Result<void, ValidationError | LayoutError> {
      const result = bus.dispatch(createCommand('bin.moveFromStaging', { id, layerId, x, y }));
      return extractResult(result);
    },

    addLayer(): Result<LayerId, LayoutError> {
      const result = bus.dispatch(createCommand('layer.add', {}));
      return extractResult(result);
    },

    updateLayer(id: LayerId, updates: Partial<Layer>): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('layer.update', { id, updates }));
      return extractResult(result);
    },

    deleteLayer(id: LayerId): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('layer.delete', { id }));
      return extractResult(result);
    },

    reorderLayers(fromIndex: number, toIndex: number): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('layer.reorder', { fromIndex, toIndex }));
      return extractResult(result);
    },

    updateDrawer(updates: UpdateDrawerPayload): void {
      bus.dispatch(createCommand('drawer.update', updates));
    },

    setDrawerOutline(outline: DrawerOutline | null): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('drawer.setOutline', { outline }));
      return extractResult(result);
    },

    addCategory(category: Omit<Category, 'id'>): Result<CategoryId, LayoutError> {
      const result = bus.dispatch(createCommand('category.add', category));
      return extractResult(result);
    },

    updateCategory(id: CategoryId, updates: Partial<Category>): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('category.update', { id, updates }));
      return extractResult(result);
    },

    deleteCategory(id: CategoryId): Result<void, LayoutError> {
      const result = bus.dispatch(createCommand('category.delete', { id }));
      return extractResult(result);
    },

    fillLayer(
      layerId: LayerId,
      width: number,
      depth: number,
      categoryId: CategoryId,
      halfGridMode?: boolean
    ): number {
      const result = bus.dispatch(
        createCommand('bin.fillLayer', { layerId, width, depth, categoryId, halfGridMode })
      );
      if (isOk(result)) return result.value.value as number;
      return 0;
    },

    fillLayerGaps(layerId: LayerId, categoryId: CategoryId, halfGridMode?: boolean): number {
      const result = bus.dispatch(
        createCommand('bin.fillGaps', { layerId, categoryId, halfGridMode })
      );
      if (isOk(result)) return result.value.value as number;
      return 0;
    },

    expandBinsToFit(ids: BinId[]): Result<number, LayoutError> {
      const result = bus.dispatch(createCommand('bin.expandToFit', { ids }));
      return extractResult(result);
    },

    clearLayer(layerId: LayerId): number {
      const result = bus.dispatch(createCommand('bin.clearLayer', { layerId }));
      if (isOk(result)) return result.value.value as number;
      return 0;
    },

    applyChangeSet(
      changeSet: ChangeSet
    ): Result<{ refs: Readonly<Record<string, string>> }, ValidationError | LayoutError> {
      const result = bus.dispatch(createCommand('layout.applyChangeSet', { changeSet }));
      return extractResult(result);
    },

    setName(name: string): void {
      bus.dispatch(createCommand('layout.setName', { name }));
    },

    setPrintBedSize(size: number, depth?: number): void {
      bus.dispatch(createCommand('layout.setPrintBedSize', { size, depth }));
    },

    setGridUnitMm(mm: number): void {
      bus.dispatch(createCommand('layout.setGridUnitMm', { mm }));
    },

    setGridUnitMmY(mm: number | null): void {
      bus.dispatch(createCommand('layout.setGridUnitMmY', { mm }));
    },

    setMagnetAnchor(anchor: 'edge' | 'center'): void {
      bus.dispatch(createCommand('layout.setMagnetAnchor', { anchor }));
    },

    setLowProfileBase(enabled: boolean): void {
      bus.dispatch(createCommand('layout.setLowProfileBase', { enabled }));
    },

    setHeightUnitMm(mm: number): void {
      bus.dispatch(createCommand('layout.setHeightUnitMm', { mm }));
    },

    setBaseplateParams(params: StoredBaseplateParams, gridShift?: GridShiftChange): void {
      bus.dispatch(createCommand('layout.setBaseplateParams', { params, gridShift }));
    },

    setActiveBaseplate(designId: BaseplateDesignId | null, params: StoredBaseplateParams): void {
      bus.dispatch(createCommand('layout.setActiveBaseplate', { designId, params }));
    },

    setCloudShare(layoutId: LayoutId, share: CloudShareInfo): Promise<void> {
      return queueLibraryWrite(() => {
        bus.dispatch(createCommand('library.setCloudShare', { layoutId, shareInfo: share }));
      });
    },

    clearCloudShare(layoutId: LayoutId, deleteTokens: string[]): Promise<void> {
      return queueLibraryWrite(() => {
        bus.dispatch(createCommand('library.clearCloudShare', { layoutId, deleteTokens }));
      });
    },
  };
}
