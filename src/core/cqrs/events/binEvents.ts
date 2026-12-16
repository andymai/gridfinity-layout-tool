/**
 * Bin Domain Events
 *
 * Events are past-tense facts that describe what happened.
 * They carry enough data to reconstruct the change in both directions.
 */

import type { BaseDomainEvent } from '../types';
import type { Bin, BinId, GridUnits, LayerId, OverhangConfig } from '@/core/types';

export type BinAddedEvent = BaseDomainEvent<'bin.added', { readonly bin: Bin }>;

export type BinUpdatedEvent = BaseDomainEvent<
  'bin.updated',
  {
    readonly id: BinId;
    readonly changes: Partial<Bin>;
    readonly previous: Partial<Bin>;
  }
>;

export type BinDeletedEvent = BaseDomainEvent<'bin.deleted', { readonly bin: Bin }>;

export type BinsDeletedEvent = BaseDomainEvent<
  'bin.batchDeleted',
  { readonly bins: ReadonlyArray<Bin> }
>;

export type BinDuplicatedEvent = BaseDomainEvent<
  'bin.duplicated',
  { readonly sourceId: BinId; readonly newBin: Bin }
>;

export type BinMovedToStagingEvent = BaseDomainEvent<
  'bin.movedToStaging',
  { readonly id: BinId; readonly previousLayerId: LayerId }
>;

export type BinsMovedToStagingEvent = BaseDomainEvent<
  'bin.batchMovedToStaging',
  {
    readonly moves: ReadonlyArray<{ readonly id: BinId; readonly previousLayerId: LayerId }>;
  }
>;

// Each bin keeps its x and y. `previousOverhang` is the explicit overhang the
// move dropped, as `bin.update` drops it on a layer change.
export type BinsRestoredFromStagingEvent = BaseDomainEvent<
  'bin.restoredFromStaging',
  {
    readonly layerId: LayerId;
    readonly moves: ReadonlyArray<{
      readonly id: BinId;
      readonly previousOverhang?: OverhangConfig;
    }>;
  }
>;

// `height` is optional only for back-compat with persisted events that
// predate the field; new events always include it. apply() leaves
// `bin.height` untouched when reading an event without it.
// `previousOverhang` is there when the move drops the bin's overhang.
export type BinMovedFromStagingEvent = BaseDomainEvent<
  'bin.movedFromStaging',
  {
    readonly id: BinId;
    readonly layerId: LayerId;
    readonly x: number;
    readonly y: number;
    readonly height?: number;
    readonly previousOverhang?: OverhangConfig;
  }
>;

// `fillType`, `width`, `depth` carry the metadata the fill-analytics
// subscriber needs to distinguish uniform vs gap fills. Optional only
// for back-compat with persisted events that predate the fields; the
// subscriber silently ignores events without `fillType`.
export type LayerFilledEvent = BaseDomainEvent<
  'bin.layerFilled',
  {
    readonly layerId: LayerId;
    readonly binsCreated: number;
    readonly bins: ReadonlyArray<Bin>;
    readonly fillType?: 'uniform' | 'gaps';
    readonly width?: number;
    readonly depth?: number;
  }
>;

// Placements are absolute, not deltas, so replaying the event is idempotent.
// `previous` mirrors `bin.updated` so the change reads in both directions;
// a bin with no prior overhang simply omits the field.
export type BinsExpandedToFitEvent = BaseDomainEvent<
  'bin.expandedToFit',
  {
    readonly placements: ReadonlyArray<{
      readonly id: BinId;
      readonly x: GridUnits;
      readonly y: GridUnits;
      readonly overhang: OverhangConfig;
    }>;
    readonly previous: ReadonlyArray<{
      readonly id: BinId;
      readonly x: GridUnits;
      readonly y: GridUnits;
      readonly overhang?: OverhangConfig;
    }>;
  }
>;

export type LayerClearedEvent = BaseDomainEvent<
  'bin.layerCleared',
  {
    readonly layerId: LayerId;
    readonly binsRemoved: number;
    readonly bins: ReadonlyArray<Bin>;
  }
>;

export type BinEvent =
  | BinAddedEvent
  | BinUpdatedEvent
  | BinDeletedEvent
  | BinsDeletedEvent
  | BinDuplicatedEvent
  | BinMovedToStagingEvent
  | BinsMovedToStagingEvent
  | BinsRestoredFromStagingEvent
  | BinMovedFromStagingEvent
  | LayerFilledEvent
  | BinsExpandedToFitEvent
  | LayerClearedEvent;
