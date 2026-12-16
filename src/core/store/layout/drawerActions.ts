import type { Drawer, GridUnits, HeightUnits } from '@/core/types';
import { effectiveGridUnitMmY } from '@/core/types';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { clamp } from '@/shared/utils/math';
import { drawerSizeFloors, isOutlineFullRectangle } from '@/shared/utils/drawerOutline';
import { drawerHeightFloor } from '@/shared/utils/restingStack';
import { computeDisplacedBins } from '@/core/cqrs/v2/domain/drawer/displacement';
import type { SetLocal } from './types';

export function createDrawerActions(setLocal: SetLocal) {
  return {
    previewDrawerSize: (size: Partial<Pick<Drawer, 'width' | 'depth'>>): void => {
      setLocal((state) => {
        const { drawer } = state.layout;
        const floors = drawerSizeFloors(
          drawer,
          state.layout.gridUnitMm,
          effectiveGridUnitMmY(state.layout)
        );
        if (size.width !== undefined) {
          drawer.width = clamp(size.width, floors.width, CONSTRAINTS.GRID_MAX) as GridUnits;
        }
        if (size.depth !== undefined) {
          drawer.depth = clamp(size.depth, floors.depth, CONSTRAINTS.GRID_MAX) as GridUnits;
        }
      });
    },

    updateDrawer: (updates: Partial<Drawer>): void => {
      setLocal((state) => {
        const drawer = state.layout.drawer;
        const oldWidth = drawer.width as number;
        const oldDepth = drawer.depth as number;
        const gridUnitMmY = effectiveGridUnitMmY(state.layout);

        // With a custom outline active the shrink floor rises to the
        // outline's bounding half-unit grid on any axis the recorded
        // measurement does not already hold — a resize must never mutate the
        // user's shape; same rule as the CQRS updateDrawer command.
        const floors = drawerSizeFloors(drawer, state.layout.gridUnitMm, gridUnitMmY);

        if (updates.width !== undefined) {
          drawer.width = clamp(updates.width, floors.width, CONSTRAINTS.GRID_MAX) as GridUnits;
        }
        if (updates.depth !== undefined) {
          drawer.depth = clamp(updates.depth, floors.depth, CONSTRAINTS.GRID_MAX) as GridUnits;
        }
        if (updates.fractionalEdgeX !== undefined) {
          drawer.fractionalEdgeX = updates.fractionalEdgeX;
        }
        if (updates.fractionalEdgeY !== undefined) {
          drawer.fractionalEdgeY = updates.fractionalEdgeY;
        }

        // Move bins that no longer fit (bounds or outline) to staging. Planar
        // fit only depends on width/depth/outline — skip the geometry pass for
        // height/fractional-edge updates (this action runs per pointermove).
        const planarChanged =
          (drawer.width as number) !== oldWidth || (drawer.depth as number) !== oldDepth;
        if (planarChanged) {
          // A shrink can land exactly on the outline's bounding rectangle;
          // rectangle-equivalent outlines normalize to "no outline" everywhere
          // else, so drop it here too (same rule as the CQRS command).
          if (
            drawer.outline !== undefined &&
            isOutlineFullRectangle(
              drawer.outline,
              drawer.width * state.layout.gridUnitMm,
              drawer.depth * gridUnitMmY
            )
          ) {
            delete drawer.outline;
          }
          const displaced = new Set(
            computeDisplacedBins(
              state.layout.bins,
              drawer,
              state.layout.baseplateParams,
              state.layout.gridUnitMm,
              gridUnitMmY
            )
          );
          if (displaced.size > 0) {
            state.layout.bins = state.layout.bins.map((bin) =>
              displaced.has(bin.id) && bin.layerId !== STAGING_ID
                ? { ...bin, layerId: STAGING_ID }
                : bin
            );
          }
        }

        // The floor counts only bins still placed after any displacement above.
        if (updates.height !== undefined) {
          drawer.height = Math.max(
            updates.height,
            drawerHeightFloor(state.layout.bins, state.layout.layers, drawer.height)
          ) as HeightUnits;
        }
      });
    },
  };
}
