import { STAGING_ID } from '@/core/constants';
import { gridUnits } from '@/core/types';
import type { Coord, Drawer, LayerId, Layout, ValidationResult } from '@/core/types';
import type { Placement, PlacementGhost } from '@/core/store/interaction';
import { canPlaceBin } from '@/shared/utils/validation';
import { freeTurnUpdates } from '@/shared/utils/rotation';
import { findFirstFit } from '@/shared/utils/findFirstFit';

function inside(value: number, max: number) {
  return gridUnits(Math.max(0, Math.min(value, max)));
}

function within(ghost: PlacementGhost, drawer: Drawer): PlacementGhost {
  return {
    ...ghost,
    x: inside(ghost.x, drawer.width - ghost.width),
    y: inside(ghost.y, drawer.depth - ghost.depth),
  };
}

/** The ghost moved so that the cell under the pointer sits at its middle. */
export function ghostUnderPointer(
  cell: Coord,
  ghost: PlacementGhost,
  drawer: Drawer,
  step: number
): PlacementGhost {
  const lead = (size: number) => Math.floor((size / step - 1) / 2) * step;
  return within(
    {
      ...ghost,
      x: gridUnits(cell.x - lead(ghost.width)),
      y: gridUnits(cell.y - lead(ghost.depth)),
    },
    drawer
  );
}

export function nudgeGhost(
  ghost: PlacementGhost,
  dx: number,
  dy: number,
  drawer: Drawer
): PlacementGhost {
  return within({ ...ghost, x: gridUnits(ghost.x + dx), y: gridUnits(ghost.y + dy) }, drawer);
}

export function turnGhost(placement: Placement, drawer: Drawer): PlacementGhost {
  const { ghost, request } = placement;
  const turned = freeTurnUpdates({
    width: ghost.width,
    depth: ghost.depth,
    halfTurned: ghost.halfTurned,
    linkedDesignId: request.designId,
    pairId: undefined,
    cellMask: request.cellMask,
  });
  return within({ ...ghost, ...turned }, drawer);
}

export function checkGhost(
  placement: Placement,
  layout: Layout,
  layerId: LayerId
): ValidationResult {
  const { ghost, request } = placement;
  return canPlaceBin(
    {
      x: ghost.x,
      y: ghost.y,
      width: ghost.width,
      depth: ghost.depth,
      height: request.height,
      linkedDesignId: request.designId,
      cellMask: request.cellMask,
      halfTurned: ghost.halfTurned === true,
    },
    layerId,
    layout
  );
}

/** The first free spot for the ghost as it stands, or null when none is left on the layer. */
export function nextFreeGhost(
  placement: Placement,
  layout: Layout,
  layerId: LayerId,
  step: number
): PlacementGhost | null {
  const { ghost, request } = placement;
  const fit = findFirstFit(layout, layerId, ghost.width, ghost.depth, request.height, {
    step,
    linkedDesignId: request.designId,
    cellMask: request.cellMask,
    turn: false,
    // The search checks the shape as authored; a half-turned ghost covers other cells.
    accept: (rect) =>
      checkGhost({ ...placement, ghost: { ...ghost, x: rect.x, y: rect.y } }, layout, layerId)
        .valid,
  });
  return fit === null ? null : { ...ghost, x: fit.x, y: fit.y };
}

/** The ghost still covers the bin its last click placed, so it shows nothing until the pointer moves on. */
export function restsOnLastDrop(placement: Placement, layout: Layout): boolean {
  const last = placement.placedIds.at(-1);
  const bin = last === undefined ? undefined : layout.bins.find((b) => b.id === last);
  const { ghost } = placement;
  return (
    bin !== undefined &&
    bin.layerId !== STAGING_ID &&
    bin.x === ghost.x &&
    bin.y === ghost.y &&
    bin.width === ghost.width &&
    bin.depth === ghost.depth &&
    (bin.halfTurned === true) === (ghost.halfTurned === true)
  );
}
