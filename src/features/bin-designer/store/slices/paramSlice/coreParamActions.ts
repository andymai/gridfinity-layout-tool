/**
 * Core bin-param actions: whole-`params` writes, reset-to-defaults, and the
 * custom-shape `cellMask`. `setParams` writes through `paramsAfterSet`, which
 * Ask AI also uses to preview the same write.
 */

import { castDraft, current } from 'immer';
import type { BinParams } from '@/features/bin-designer/types';
import { isErr } from '@/core/result';
import { validateCompartmentSizes } from '@/features/bin-designer/utils/validation';
import {
  applyCutoutFillAnchor,
  captureCutoutFill,
  defaultsForNewDesign,
  paramsNeedHalfGridMode,
  pushHistoryEntry,
} from '@/features/bin-designer/store/helpers';
import { paramsAfterSet, reshapeOrClearMask } from '@/features/bin-designer/utils/paramWrite';
import {
  MASK_CELLS_PER_UNIT,
  type CellMask,
  isAllFilled,
  validateMask,
} from '@/shared/utils/cellMask';
import type { Set, Get } from './types';

export function createCoreParamActions(set: Set, get: Get) {
  return {
    // Param actions
    setParam: <K extends keyof BinParams>(key: K, value: BinParams[K]) => {
      // Guard compartment configuration changes against degenerate cell sizes
      if (key === 'compartments') {
        const { params } = get();
        const newCompartments = value as BinParams['compartments'];
        const result = validateCompartmentSizes(
          params.width,
          params.depth,
          params.wallThickness,
          newCompartments.cols,
          newCompartments.rows,
          newCompartments.thickness,
          params.gridUnitMm,
          params.gridUnitMmY
        );
        if (isErr(result)) return;
      }

      set((state) => {
        pushHistoryEntry(state);
        const heldFill = captureCutoutFill(state);
        state.params[key] = value;
        // When the bin footprint grows or shrinks, keep a custom shape mask
        // aligned to the new dimensions. New cells default to filled so a
        // resize never silently erases the user's existing shape.
        if ((key === 'width' || key === 'depth') && state.params.cellMask) {
          state.params.cellMask = reshapeOrClearMask(
            state.params.cellMask,
            state.params.width,
            state.params.depth
          );
        }
        // The owner is reshaping the wall the default shelf hangs under, so it
        // follows. Not in `setParams`, which also loads shared designs whole.
        if (key === 'extraWallHeightMm' && state.params.label.enabled) {
          state.params.label.followsExtraWallHeight = true;
        }
        applyCutoutFillAnchor(state, heldFill);
      });
    },

    setParams: (partial: Partial<BinParams>) => {
      // Guard compartment configuration changes against degenerate cell sizes
      if (partial.compartments) {
        const { params } = get();
        const width = partial.width ?? params.width;
        const depth = partial.depth ?? params.depth;
        const wallThickness = partial.wallThickness ?? params.wallThickness;
        const gridUnitMm = partial.gridUnitMm ?? params.gridUnitMm;
        const gridUnitMmY = partial.gridUnitMmY ?? params.gridUnitMmY;
        const result = validateCompartmentSizes(
          width,
          depth,
          wallThickness,
          partial.compartments.cols,
          partial.compartments.rows,
          partial.compartments.thickness,
          gridUnitMm,
          gridUnitMmY
        );
        if (isErr(result)) return;
      }

      set((state) => {
        pushHistoryEntry(state);
        state.params = castDraft(paramsAfterSet(current(state.params), partial));
      });
    },

    resetToDefaults: () => {
      set((state) => {
        pushHistoryEntry(state);
        state.params = { ...defaultsForNewDesign() };
        // Keep UI toggles in sync with the resolved params: a custom default
        // may carry fractional dimensions (→ half-grid mode), and defaults
        // always strip `cellMask` (→ shape editor closed). Without this the
        // toggles would leak the previous design's state.
        state.ui.halfGridMode = paramsNeedHalfGridMode(state.params);
        state.ui.shapeEditorOpen = false;
      });
    },

    // The preview is the whole bin either way: the switch only decides what an
    // export cuts, so the mesh stays.
    setSplitToFitBed: (on: boolean) => {
      set((state) => {
        pushHistoryEntry(state, { affectsGeometry: false });
        if (on) delete state.params.splitToFitBed;
        else state.params.splitToFitBed = false;
      });
    },

    // Custom bin shape (cellMask). Setting undefined or a fully-filled mask
    // routes the generator through the rectangle fast-path. Partial masks
    // produce a polygon footprint. Rejects masks that fail structural
    // validation (empty / disconnected / holes) or whose dimensions don't
    // match the current width/depth at half-bin resolution — a mismatched
    // mask would otherwise trip assertValidMask in the generator.
    setCellMask: (mask: CellMask | undefined) => {
      let next: CellMask | undefined;
      if (mask === undefined || isAllFilled(mask)) {
        next = undefined;
      } else {
        const { width, depth } = get().params;
        if (mask.cols !== Math.round(width * MASK_CELLS_PER_UNIT)) return;
        if (mask.rows !== Math.round(depth * MASK_CELLS_PER_UNIT)) return;
        if (validateMask(mask) !== null) return;
        next = mask;
      }
      set((state) => {
        pushHistoryEntry(state);
        state.params.cellMask = next;
      });
    },
  };
}
