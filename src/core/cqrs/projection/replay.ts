/**
 * Event Replay — rebuild state from an event stream.
 *
 * Debugging/dev tool. Pure-function reducer over DomainEvent — no
 * dependency on the live store; safe to run against arbitrary baseline
 * + history. Operates on the legacy event stream, separate from the
 * v2 apply()/draft path.
 */

import type { BinId, Layout } from '@/core/types';
import { gridUnits, heightUnits, mm } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { produce } from 'immer';
import type { DomainEvent } from '../events';
import { applyChangeSetEvents } from '../changeSet/simulate';
import { settledBins } from '@/core/cqrs/v2/domain/drawer/displacement';
import {
  moveOutdatesPrint,
  withoutMarksOutdatedByFrame,
  withoutPrintedMarks,
} from '@/core/cqrs/v2/domain/bin/printedMark';

/**
 * Apply a single domain event to a layout, producing a new layout.
 * Pure function — does not mutate the input.
 */
export function applyEvent(layout: Layout, event: DomainEvent): Layout {
  const next = structuredClone(layout);

  switch (event.type) {
    case 'bin.added':
      next.bins.push(event.payload.bin);
      break;

    case 'bin.updated': {
      const bin = next.bins.find((b) => b.id === event.payload.id);
      if (bin) Object.assign(bin, event.payload.changes);
      break;
    }

    case 'bin.deleted':
      next.bins = next.bins.filter((b) => b.id !== event.payload.bin.id);
      break;

    case 'bin.batchDeleted': {
      const ids = new Set(event.payload.bins.map((b) => b.id));
      next.bins = next.bins.filter((b) => !ids.has(b.id));
      break;
    }

    case 'bin.duplicated':
      next.bins.push(event.payload.newBin);
      break;

    case 'bin.movedToStaging': {
      const bin = next.bins.find((b) => b.id === event.payload.id);
      if (bin) bin.layerId = STAGING_ID;
      break;
    }

    case 'bin.batchMovedToStaging': {
      const ids = new Set(event.payload.moves.map((m) => m.id));
      next.bins = next.bins.map((b) => (ids.has(b.id) ? { ...b, layerId: STAGING_ID } : b));
      break;
    }

    case 'bin.restoredFromStaging': {
      const ids = new Set(event.payload.moves.map((m) => m.id));
      const { layerId } = event.payload;
      next.bins = next.bins.map((b) => {
        if (!ids.has(b.id)) return b;
        const restored = { ...b, layerId, overhang: undefined };
        return moveOutdatesPrint(b, restored, next)
          ? { ...restored, printed: undefined }
          : restored;
      });
      break;
    }

    case 'bin.movedFromStaging': {
      const bin = next.bins.find((b) => b.id === event.payload.id);
      if (bin) {
        const before = { ...bin };
        bin.layerId = event.payload.layerId;
        bin.x = gridUnits(event.payload.x);
        bin.y = gridUnits(event.payload.y);
        // `height` is optional for back-compat with persisted events
        // that predate the field; leave it untouched in that case.
        if (event.payload.height !== undefined) {
          bin.height = heightUnits(event.payload.height);
        }
        if (event.payload.previousOverhang !== undefined) bin.overhang = undefined;
        if (bin.printed === true && moveOutdatesPrint(before, bin, next)) bin.printed = undefined;
      }
      break;
    }

    case 'bin.layerFilled':
      next.bins.push(...event.payload.bins);
      break;

    case 'bin.expandedToFit': {
      const byId = new Map(event.payload.placements.map((p) => [p.id, p]));
      next.bins = next.bins.map((b) => {
        const p = byId.get(b.id);
        if (!p) return b;
        const moved = { ...b, x: p.x, y: p.y, overhang: p.overhang };
        return moveOutdatesPrint(b, moved, next) ? { ...moved, printed: undefined } : moved;
      });
      break;
    }

    case 'bin.layerCleared': {
      const clearedIds = new Set(event.payload.bins.map((b) => b.id));
      next.bins = next.bins.filter((b) => !clearedIds.has(b.id));
      break;
    }

    case 'layer.added':
      next.layers.push(event.payload.layer);
      break;

    case 'layer.updated': {
      const layer = next.layers.find((l) => l.id === event.payload.id);
      if (layer) Object.assign(layer, event.payload.changes);
      break;
    }

    case 'layer.deleted': {
      const deletedLayerId = event.payload.layer.id;
      next.layers = next.layers.filter((l) => l.id !== deletedLayerId);
      // Use the explicit `displacedBinIds` set when present so replay
      // reproduces the cascade even against a divergent layout; fall
      // back to "all bins on the deleted layer" for events that predate
      // the field. (Local annotation: TS doesn't narrow optional fields
      // cleanly through the DomainEvent discriminated union.)
      const ids: ReadonlyArray<BinId> | undefined = event.payload.displacedBinIds;
      if (ids !== undefined) {
        const idSet = new Set<BinId>(ids);
        next.bins = next.bins.map((b) => (idSet.has(b.id) ? { ...b, layerId: STAGING_ID } : b));
      } else {
        next.bins = next.bins.map((b) =>
          b.layerId === deletedLayerId ? { ...b, layerId: STAGING_ID } : b
        );
      }
      break;
    }

    case 'layer.reordered': {
      const { fromIndex, toIndex } = event.payload;
      const [moved] = next.layers.splice(fromIndex, 1);
      next.layers.splice(toIndex, 0, moved);
      break;
    }

    case 'category.added':
      next.categories.push(event.payload.category);
      break;

    case 'category.updated': {
      const cat = next.categories.find((c) => c.id === event.payload.id);
      if (cat) Object.assign(cat, event.payload.changes);
      break;
    }

    case 'category.deleted':
      next.categories = next.categories.filter((c) => c.id !== event.payload.category.id);
      break;

    case 'drawer.updated': {
      const { changes, displacedBinIds, shiftBins } = event.payload;
      next.bins = withoutMarksOutdatedByFrame(
        next.bins,
        next,
        { drawer: { ...next.drawer, ...changes }, baseplateParams: next.baseplateParams },
        settledBins(next.bins, displacedBinIds ?? [], shiftBins)
      );
      Object.assign(next.drawer, event.payload.changes);
      // Mirror updateDrawer.apply(): a reset-to-rectangle rides as an
      // explicitly-undefined outline; the key must end up absent, not
      // present-undefined, or replayed state diverges from live state.
      if ('outline' in event.payload.changes && event.payload.changes.outline === undefined) {
        delete next.drawer.outline;
      }
      if ('measuredMm' in event.payload.changes && event.payload.changes.measuredMm === undefined) {
        delete next.drawer.measuredMm;
      }
      if ('gridShiftX' in event.payload.changes && event.payload.changes.gridShiftX === undefined) {
        delete next.drawer.gridShiftX;
      }
      if ('gridShiftY' in event.payload.changes && event.payload.changes.gridShiftY === undefined) {
        delete next.drawer.gridShiftY;
      }
      break;
    }

    case 'drawer.outlineSet': {
      if (event.payload.outline === undefined) {
        delete next.drawer.outline;
      } else {
        next.drawer.outline = event.payload.outline;
      }
      const displaced = new Set(event.payload.displacedBinIds);
      if (displaced.size > 0) {
        next.bins = next.bins.map((bin) =>
          displaced.has(bin.id) ? { ...bin, layerId: STAGING_ID } : bin
        );
      }
      break;
    }

    case 'layout.nameSet':
      next.name = event.payload.name;
      break;

    case 'layout.printBedSizeSet':
      next.printBedSize = mm(event.payload.size);
      next.printBedDepth = event.payload.depth !== undefined ? mm(event.payload.depth) : undefined;
      break;

    case 'layout.gridUnitMmSet':
      if (event.payload.mm !== event.payload.previousMm) {
        next.bins = withoutPrintedMarks(next.bins);
      }
      next.gridUnitMm = mm(event.payload.mm);
      break;

    case 'layout.gridUnitMmYSet': {
      const before = event.payload.previousMmY ?? next.gridUnitMm;
      const after = event.payload.mm ?? next.gridUnitMm;
      if (before !== after) next.bins = withoutPrintedMarks(next.bins);
      next.gridUnitMmY = event.payload.mm === null ? undefined : mm(event.payload.mm);
      break;
    }

    case 'layout.magnetAnchorSet':
      next.magnetAnchor = event.payload.anchor;
      break;

    case 'layout.lowProfileBaseSet':
      if (event.payload.enabled !== event.payload.previousEnabled) {
        next.bins = withoutPrintedMarks(next.bins);
      }
      if (event.payload.enabled) next.lowProfileBase = true;
      else delete next.lowProfileBase;
      break;

    case 'layout.heightUnitMmSet':
      if (event.payload.mm !== event.payload.previousMm) {
        next.bins = withoutPrintedMarks(next.bins);
      }
      next.heightUnitMm = mm(event.payload.mm);
      break;

    case 'layout.baseplateParamsSet': {
      next.bins = withoutMarksOutdatedByFrame(next.bins, next, {
        drawer: next.drawer,
        baseplateParams: event.payload.params,
      });
      next.baseplateParams = event.payload.params;
      // Mirror setBaseplateParams.apply(): padding moves the perimeter frame
      //, so the event may carry a displacement cascade. Absent on
      // events that predate the field — bins stay untouched then.
      const displaced = new Set(event.payload.displacedBinIds ?? []);
      if (displaced.size > 0) {
        next.bins = next.bins.map((bin) =>
          displaced.has(bin.id) ? { ...bin, layerId: STAGING_ID } : bin
        );
      }
      break;
    }

    case 'layout.activeBaseplateSet': {
      next.activeBaseplateId = event.payload.designId;
      next.bins = withoutMarksOutdatedByFrame(next.bins, next, {
        drawer: next.drawer,
        baseplateParams: event.payload.params,
      });
      next.baseplateParams = event.payload.params;
      const displaced = new Set(event.payload.displacedBinIds ?? []);
      if (displaced.size > 0) {
        next.bins = next.bins.map((bin) =>
          displaced.has(bin.id) ? { ...bin, layerId: STAGING_ID } : bin
        );
      }
      break;
    }

    case 'layout.changeSetApplied':
      return produce(next, (draft) => {
        applyChangeSetEvents(draft, event.payload.events);
      });

    // These leave the layout as it is, or carry no layout to replay.
    case 'layout.restored':
    case 'designer.saved':
    case 'library.activeLayoutSwitched':
    case 'library.authorNameSet':
    case 'library.cloudShareCleared':
    case 'library.cloudShareUpdated':
    case 'library.entryCreated':
    case 'library.entryDeleted':
    case 'library.entryDuplicated':
    case 'library.entryRenamed':
    case 'library.entryUpdated':
      break;
  }

  return next;
}

/**
 * Replay a sequence of events onto a base layout state.
 */
export function replayEvents(baseLayout: Layout, events: ReadonlyArray<DomainEvent>): Layout {
  return events.reduce<Layout>((layout, event) => applyEvent(layout, event), baseLayout);
}
