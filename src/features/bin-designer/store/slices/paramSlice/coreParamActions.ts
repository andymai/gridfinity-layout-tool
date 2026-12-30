/**
 * Core bin-param actions: whole-`params` writes, reset-to-defaults, and the
 * custom-shape `cellMask`. `setParams` writes through `paramsAfterSet`, which
 * Ask AI also uses to preview the same write.
 */

import { castDraft, current } from 'immer';
import type { BinParams } from '@/features/bin-designer/types';
import { deriveInteriorCard } from '@/features/bin-designer/types/interior';
import { isErr } from '@/core/result';
import { validateParamsCompartments } from '@/features/bin-designer/utils/validation';
import {
  applyCutoutFillAnchor,
  captureCutoutFill,
  defaultsForNewDesign,
  forgetDesignUi,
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
import { withShapeOverhang } from '@/shared/utils/bodyShape';
import { withStoreSyncs } from '@/shared/utils/derivedParams';
import type { SetParamsOptions } from '@/features/bin-designer/types/designerState';
import type { Set, Get } from './types';

export function createCoreParamActions(set: Set, get: Get) {
  return {
    // Param actions
    setParam: <K extends keyof BinParams>(key: K, value: BinParams[K]) => {
      // Guard compartment configuration changes against degenerate cell sizes
      if (key === 'compartments') {
        const { params } = get();
        const result = validateParamsCompartments(params, value as BinParams['compartments']);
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

    setParams: (partial: Partial<BinParams>, options?: SetParamsOptions) => {
      // Guard compartment configuration changes against degenerate cell sizes
      if (partial.compartments) {
        const { params } = get();
        const written = withStoreSyncs(paramsAfterSet(params, partial, options));
        const result = validateParamsCompartments(written);
        if (isErr(result)) return;
      }

      set((state) => {
        pushHistoryEntry(state);
        state.params = castDraft(paramsAfterSet(current(state.params), partial, options));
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
        state.ui.interiorCard = deriveInteriorCard(state.params.style, state.params.compartments);
        state.ui.bentoWorkspaceOpen = false;
        forgetDesignUi(state);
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
        const { overhang } = withShapeOverhang(get().params, { ...get().params, cellMask: next });
        state.params.cellMask = next;
        if (overhang) state.params.overhang = castDraft(overhang);
      });
    },
  };
}
