/**
 * Compartment actions: grid resize, merge/split, per-compartment labels,
 * plate widths/icons, divider height, and divider overrides.
 */

import { frontPlateTakesCaption } from '@/shared/utils/lowFrontLabelPlan';
import type { LabelPlateIconId } from '@/shared/constants/labelPlates';
import { TEXT_MAX_LENGTH } from '@/features/bin-designer/types/text';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_CUTOUT_COLOR } from '@/features/bin-designer/constants/defaults';
import {
  DEFAULT_COMPARTMENT_COLOR_SCOPE,
  MAX_COMPARTMENT_FLOOR_RAISE_MM,
} from '@/features/bin-designer/types/compartments';
import type {
  CompartmentColorScope,
  DividerOverride,
} from '@/features/bin-designer/types/compartments';
import { isErr, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { getFeatureStatus } from '@/shared/constraints';
import {
  isRectangularSelection,
  mergeCells,
  splitCompartment,
} from '@/features/bin-designer/utils/compartments';
import { validateParamsCompartments } from '@/features/bin-designer/utils/validation';
import { pushHistoryEntry } from '@/features/bin-designer/store/helpers';
import { carrySlotFields, regridCompartments, withSlot } from '@/shared/utils/compartmentRemap';
import { sameJson } from '@/shared/utils/stableJson';
import { normalizeLabelList } from '@/shared/utils/labelList';
import { hasMovedWalls } from '@/features/bin-designer/types/interior';
import {
  compartmentSizeTable,
  planCompartmentSizes,
} from '@/features/bin-designer/utils/compartmentSizePlan';
import type {
  CompartmentSizeProblem,
  CompartmentSizes,
  CompartmentSizeSources,
} from '@/features/bin-designer/utils/compartmentSizePlan';
import { castDraft } from 'immer';
import type { Set, Get } from './types';

export function createCompartmentActions(set: Set, get: Get) {
  return {
    // Compartment actions
    setCompartmentGrid: (cols: number, rows: number): number => {
      const { params } = get();
      const result = validateParamsCompartments(params, {
        cols,
        rows,
        thickness: params.compartments.thickness,
      });
      if (isErr(result)) return 0;

      // Best-effort carry of labels by position; the rest are counted so the
      // UI can warn instead of dropping them silently.
      const regrid = regridCompartments(params.compartments, cols, rows);

      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = castDraft(regrid.compartments);
      });
      return regrid.droppedCount;
    },

    setCompartmentSizes: (
      sizes: CompartmentSizes,
      sources: CompartmentSizeSources
    ): Result<number, CompartmentSizeProblem> => {
      const { params } = get();
      const plan = planCompartmentSizes(params, sizes, []);
      if (isErr(plan)) return plan;

      const old = compartmentSizeTable(params);
      const remap = new Map<number, number>();
      sources.rows.forEach((fromRow, row) => {
        sources.columns.forEach((fromCol, col) => {
          if (!old || fromRow === null || fromCol === null) return;
          remap.set(
            old.ids[fromRow * old.columns.length + fromCol],
            row * sources.columns.length + col
          );
        });
      });
      const next = carrySlotFields(params.compartments, plan.value, remap);
      if (sameJson(next, params.compartments)) return ok(0);

      // Full-width captions count by grid row, so they follow only while each
      // compartment is one row deep on both grids.
      const { rowTexts, span } = params.label;
      const rowsMatch =
        old?.rows.length === params.compartments.rows && next.rows === sources.rows.length;
      const nextRowTexts =
        rowTexts && rowsMatch
          ? sources.rows.map((from) => (from === null ? '' : (rowTexts[from] ?? '')))
          : rowTexts;
      const filled = (texts: readonly string[] | undefined): number =>
        (texts ?? []).filter((text) => text.trim() !== '').length;
      const dropped =
        span === true
          ? filled(rowTexts) - filled(nextRowTexts)
          : filled(params.compartments.compartmentTexts) - filled(next.compartmentTexts);

      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = castDraft(next);
        if (nextRowTexts !== rowTexts) state.params.label.rowTexts = nextRowTexts?.slice();
        // Grid dividers keeps every wall on a grid line; only Bento can show a moved one.
        if (hasMovedWalls(next)) state.ui.interiorCard = 'bento';
      });
      return ok(dropped);
    },

    mergeCells: (cellIndices: readonly number[]) => {
      if (cellIndices.length < 2) return;
      const { params } = get();
      const { cols } = params.compartments;

      // Guard before the history entry so a non-rectangular selection (which the
      // canonical mergeCells rejects with null) stays a true no-op.
      if (!isRectangularSelection(cols, cellIndices)) return;

      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments =
          mergeCells(state.params.compartments, cellIndices) ?? state.params.compartments;
      });
    },

    splitCompartment: (compartmentId: number) => {
      const { params } = get();
      // Splitting produces individual cells -- validate full grid is viable
      const result = validateParamsCompartments(params);
      if (isErr(result)) return;

      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = splitCompartment(state.params.compartments, compartmentId);
      });
    },

    resetCompartments: () => {
      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = { ...DEFAULT_BIN_PARAMS.compartments };
      });
    },

    setCompartmentText: (compartmentId: number, text: string) => {
      const { params } = get();
      const clamped = text.slice(0, TEXT_MAX_LENGTH);
      const prev = params.compartments.compartmentTexts ?? [];
      // No-op guard: the input commits on both idle and blur (see
      // CompartmentTextInput), so an idle-flushed value followed by a blur must
      // not push a second, identical history entry / regeneration.
      if ((prev[compartmentId] ?? '') === clamped) return;

      // Away from the plates of a low front, only a label tab prints a caption, so
      // text written with the tabs off would never become geometry. Enabling comes
      // in the SAME history entry: two writes would cost two undos to get back.
      // Never turn it on where the constraint engine has ruled label tabs out
      // (slotted, spacer): that would be a state the panel refuses to show.
      const turnTabsOn =
        clamped !== '' &&
        !params.label.enabled &&
        !frontPlateTakesCaption(params, compartmentId) &&
        getFeatureStatus(params, 'label').available;

      set((state) => {
        pushHistoryEntry(state);
        const next = prev.slice();
        while (next.length <= compartmentId) next.push('');
        next[compartmentId] = clamped;
        while (next.length > 0 && next[next.length - 1] === '') next.pop();
        state.params.compartments = {
          ...state.params.compartments,
          ...(next.length > 0 ? { compartmentTexts: next } : { compartmentTexts: undefined }),
        };
        if (turnTabsOn) {
          state.params.label = {
            ...state.params.label,
            enabled: true,
            followsExtraWallHeight: true,
          };
        }
      });
    },

    clearLabelText: (scope: 'compartment' | 'row') => {
      const { params } = get();
      const isRow = scope === 'row';
      if (
        isRow ? (params.label.rowTexts ?? []).length === 0 : !params.compartments.compartmentTexts
      )
        return;

      // One entry for the whole clear, so a single undo brings every caption
      // back — clearing row by row would bury the list under N history steps.
      set((state) => {
        pushHistoryEntry(state);
        if (isRow) {
          const { rowTexts: _drop, ...label } = state.params.label;
          state.params.label = label;
        } else {
          state.params.compartments = {
            ...state.params.compartments,
            compartmentTexts: undefined,
          };
        }
      });
    },

    setLabelList: (lines: readonly (readonly string[])[]) => {
      const next = normalizeLabelList(lines);
      if (sameJson(next ?? null, get().params.labelList ?? null)) return;

      set((state) => {
        pushHistoryEntry(state, { affectsGeometry: false });
        if (next === undefined) delete state.params.labelList;
        else state.params.labelList = next;
      });
    },

    setCompartmentPlateWidth: (compartmentId: number, widthU: number | null) => {
      const { params } = get();
      const prev = params.compartments.labelPlateWidths ?? [];
      // No-op guard: an unchanged value must not push a history entry or
      // regeneration. A padded explicit null and an absent slot are the same
      // auto state, so compare through the ?? null lens.
      if ((prev[compartmentId] ?? null) === widthU) return;

      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = {
          ...state.params.compartments,
          labelPlateWidths: withSlot(prev, compartmentId, widthU),
        };
      });
    },

    setCompartmentPlateIcon: (compartmentId: number, icon: LabelPlateIconId | null) => {
      const { params } = get();
      const prev = params.compartments.labelIcons ?? [];
      // No-op guard mirrors setCompartmentPlateWidth: unchanged values must
      // not push history or trigger regeneration.
      if ((prev[compartmentId] ?? null) === icon) return;

      set((state) => {
        pushHistoryEntry(state, { affectsGeometry: false });
        state.params.compartments = {
          ...state.params.compartments,
          labelIcons: withSlot(prev, compartmentId, icon),
        };
      });
    },

    setCompartmentColor: (compartmentId: number, color: string | null) => {
      const { params } = get();
      const prev = params.compartments.compartmentColors ?? [];
      if ((prev[compartmentId] ?? null) === color) return;

      set((state) => {
        // `affectsGeometry: false` like the plate icon: the colour is resolved
        // per triangle at paint time (`resolveCompartmentTriColor`), so the mesh
        // is unchanged and re-running the generator would be pure waste.
        pushHistoryEntry(state, { affectsGeometry: false });
        state.params.compartments = {
          ...state.params.compartments,
          compartmentColors: withSlot(prev, compartmentId, color),
        };
      });
    },

    setCompartmentFloorRaise: (compartmentId: number, raiseMm: number | null) => {
      const { params } = get();
      const prev = params.compartments.floorRaises ?? [];
      const value =
        raiseMm === null || !Number.isFinite(raiseMm) || raiseMm <= 0
          ? null
          : Math.min(MAX_COMPARTMENT_FLOOR_RAISE_MM, raiseMm);
      if ((prev[compartmentId] ?? null) === value) return;

      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = {
          ...state.params.compartments,
          floorRaises: withSlot(prev, compartmentId, value),
        };
      });
    },

    setCompartmentLabelTab: (compartmentId: number, on: boolean) => {
      const { params } = get();
      const prev = params.compartments.labelTabsOff ?? [];
      if ((prev[compartmentId] === true) === !on) return;

      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = {
          ...state.params.compartments,
          labelTabsOff: withSlot(prev, compartmentId, on ? null : true),
        };
      });
    },

    setCompartmentColorScope: (compartmentId: number, scope: CompartmentColorScope) => {
      const { params } = get();
      const prev = params.compartments.compartmentColorScopes ?? [];
      const colors = params.compartments.compartmentColors ?? [];
      // Picking a surface is how the inspector turns a compartment's colour on.
      const uncoloured = (colors[compartmentId] ?? null) === null;
      if (!uncoloured && (prev[compartmentId] ?? DEFAULT_COMPARTMENT_COLOR_SCOPE) === scope) return;

      set((state) => {
        pushHistoryEntry(state, { affectsGeometry: false });
        state.params.compartments = {
          ...state.params.compartments,
          // The default is stored as absent, so a scope set back to it collapses
          // the array away rather than pinning a value every design would carry.
          compartmentColorScopes: withSlot(
            prev,
            compartmentId,
            scope === DEFAULT_COMPARTMENT_COLOR_SCOPE ? null : scope
          ),
          ...(uncoloured && {
            compartmentColors: withSlot(colors, compartmentId, DEFAULT_CUTOUT_COLOR),
          }),
        };
      });
    },

    setCompartmentDividerHeight: (height: number | 'auto') => {
      const { params } = get();
      const prev = params.compartments.dividerHeight;
      // No-op guard: the stepper fires on every tick; an unchanged value must
      // not push a history entry. Treat undefined and 'auto' as the same state.
      const prevIsAuto = prev === undefined || prev === 'auto';
      if (height === 'auto' ? prevIsAuto : prev === height) return;

      set((state) => {
        pushHistoryEntry(state);
        if (height === 'auto') {
          // Omit the field entirely so persisted JSON stays tidy and the bin
          // shares the full-height cache bucket / cut-path geometry.
          const { dividerHeight: _drop, ...rest } = state.params.compartments;
          state.params.compartments = rest;
        } else {
          state.params.compartments = { ...state.params.compartments, dividerHeight: height };
        }
      });
    },

    setDividerOverride: (
      compartmentA: number,
      compartmentB: number,
      offsetStart: number,
      offsetEnd: number,
      rakeDeg = 0
    ) => {
      // Enforce canonical pair ordering: the validator + worker lookup all
      // assume compartmentA < compartmentB, and silently allowing unordered
      // pairs at the store would let two storage representations of the
      // same divider exist as separate entries.
      const [a, b] =
        compartmentA < compartmentB ? [compartmentA, compartmentB] : [compartmentB, compartmentA];
      const { params } = get();
      const prev = params.compartments.dividerOverrides ?? [];
      const existing = prev.find((o) => o.compartmentA === a && o.compartmentB === b);
      // No-op guard: dragging an endpoint to its current position fires this
      // action; an unchanged value would otherwise push a history entry per
      // pointer move and bloat the undo stack.
      if (
        existing &&
        existing.offsetStart === offsetStart &&
        existing.offsetEnd === offsetEnd &&
        (existing.rakeDeg ?? 0) === rakeDeg
      ) {
        return;
      }
      set((state) => {
        pushHistoryEntry(state);
        const next = prev.filter((o) => !(o.compartmentA === a && o.compartmentB === b));
        // Treat zero offsets as "remove" so the storage stays tidy and the
        // empty array can be omitted from persisted JSON.
        if (offsetStart !== 0 || offsetEnd !== 0 || rakeDeg !== 0) {
          next.push({
            compartmentA: a,
            compartmentB: b,
            offsetStart,
            offsetEnd,
            ...(rakeDeg !== 0 ? { rakeDeg } : {}),
          });
        }
        state.params.compartments = {
          ...state.params.compartments,
          ...(next.length > 0 ? { dividerOverrides: next } : { dividerOverrides: undefined }),
        };
      });
    },

    removeDividerOverride: (compartmentA: number, compartmentB: number) => {
      const [a, b] =
        compartmentA < compartmentB ? [compartmentA, compartmentB] : [compartmentB, compartmentA];
      const { params } = get();
      const prev = params.compartments.dividerOverrides ?? [];
      const next = prev.filter((o) => !(o.compartmentA === a && o.compartmentB === b));
      if (next.length === prev.length) return; // nothing changed
      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = {
          ...state.params.compartments,
          ...(next.length > 0 ? { dividerOverrides: next } : { dividerOverrides: undefined }),
        };
      });
    },

    // Whole-array write in one history entry. Applying a lean across an axis
    // touches every divider on it, and a rack is one decision: undoing it a
    // divider at a time is not what anybody means by undo.
    setDividerOverrides: (overrides: readonly DividerOverride[]) => {
      const kept = overrides.filter(
        (o) => o.offsetStart !== 0 || o.offsetEnd !== 0 || (o.rakeDeg ?? 0) !== 0
      );
      const prev = get().params.compartments.dividerOverrides ?? [];
      if (JSON.stringify(prev) === JSON.stringify(kept)) return;
      set((state) => {
        pushHistoryEntry(state);
        state.params.compartments = {
          ...state.params.compartments,
          ...(kept.length > 0 ? { dividerOverrides: kept } : { dividerOverrides: undefined }),
        };
      });
    },

    clearDividerOverrides: () => {
      const { params } = get();
      if (!params.compartments.dividerOverrides?.length) return;
      set((state) => {
        pushHistoryEntry(state);
        const { dividerOverrides: _drop, ...rest } = state.params.compartments;
        state.params.compartments = rest;
      });
    },
  };
}
