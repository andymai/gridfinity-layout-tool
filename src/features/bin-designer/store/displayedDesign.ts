/**
 * The design the 3D canvas draws. Outside a provider it is the live designer
 * store; under one it is the live store with the params, the generation and
 * the split pieces replaced, which is how a proposed design renders in a
 * second canvas while the live canvas, the store, autosave and the history
 * stay as they are.
 */

import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand';
import { DEFAULT_UI_STATE } from '../constants';
import type {
  BinParams,
  Cutout,
  DesignerState,
  GenerationState,
  SplitPieceMeshEntry,
} from '../types';
import { useDesignerStore } from './designer';
import { useCutoutSelection } from './cutoutSelection';

export type DisplayedDesignerApi = Pick<
  StoreApi<DesignerState>,
  'getState' | 'getInitialState' | 'subscribe'
>;

/** What a displayed design replaces in the live state. */
export interface DisplayedOverride {
  readonly params: BinParams;
  readonly generation: Pick<GenerationState, 'status' | 'mesh' | 'isDraft'>;
  readonly splitPieceMeshes: readonly SplitPieceMeshEntry[];
}

const DisplayedDesignContext = createContext<DisplayedDesignerApi>(useDesignerStore);

export const DisplayedDesignProvider = DisplayedDesignContext.Provider;

export function useDisplayedDesigner<T>(selector: (state: DesignerState) => T): T {
  return useStore(useContext(DisplayedDesignContext), selector);
}

interface DisplayedCutoutSelection {
  readonly selectedIds: ReadonlySet<string>;
  readonly previewOverrides: ReadonlyMap<string, Partial<Cutout>>;
}

const NO_CUTOUT_SELECTION: DisplayedCutoutSelection = {
  selectedIds: new Set(),
  previewOverrides: new Map(),
};

/**
 * The cutout editor's selection and drag overrides, for the live design only.
 * They name live cutout ids, which a proposal can reuse for other pockets.
 */
export function useDisplayedCutoutSelection(): DisplayedCutoutSelection {
  const showsLive = useContext(DisplayedDesignContext) === useDesignerStore;
  const selectedIds = useCutoutSelection((s) => s.selectedIds);
  const previewOverrides = useCutoutSelection((s) => s.previewOverrides);
  return showsLive ? { selectedIds, previewOverrides } : NO_CUTOUT_SELECTION;
}

/** For reads inside event handlers, which must not capture a render's value. */
export function useGetDisplayed(): () => DesignerState {
  return useContext(DisplayedDesignContext).getState;
}

/**
 * Pointer and panel state that points into the live design's compartments,
 * dividers and zones. On another design those ids name other things, so the
 * displayed design starts them empty.
 */
const NEUTRAL_POINTER_UI = {
  previewCompartments: DEFAULT_UI_STATE.previewCompartments,
  previewSelection: DEFAULT_UI_STATE.previewSelection,
  hoveredColorZone: DEFAULT_UI_STATE.hoveredColorZone,
  hoveredOverhangSide: DEFAULT_UI_STATE.hoveredOverhangSide,
  colorTool: DEFAULT_UI_STATE.colorTool,
  swapFirstZone: DEFAULT_UI_STATE.swapFirstZone,
  pickerOverlay: DEFAULT_UI_STATE.pickerOverlay,
  measure: DEFAULT_UI_STATE.measure,
  selectedDividerKey: DEFAULT_UI_STATE.selectedDividerKey,
  hoveredDividerKey: DEFAULT_UI_STATE.hoveredDividerKey,
  dividerTiltPreview: DEFAULT_UI_STATE.dividerTiltPreview,
  hoveredCompartmentId: DEFAULT_UI_STATE.hoveredCompartmentId,
  pinnedCompartmentId: DEFAULT_UI_STATE.pinnedCompartmentId,
  pinnedCompartmentCells: DEFAULT_UI_STATE.pinnedCompartmentCells,
  hoveredPartKey: DEFAULT_UI_STATE.hoveredPartKey,
  pointedSettings: DEFAULT_UI_STATE.pointedSettings,
  selectedPartKey: DEFAULT_UI_STATE.selectedPartKey,
  hiddenParts: DEFAULT_UI_STATE.hiddenParts,
  showAllCompartmentSizes: DEFAULT_UI_STATE.showAllCompartmentSizes,
  labelFocusCompartmentId: DEFAULT_UI_STATE.labelFocusCompartmentId,
  selectedBentoCompartmentId: DEFAULT_UI_STATE.selectedBentoCompartmentId,
} as const;

export function mergeDisplayed(live: DesignerState, override: DisplayedOverride): DesignerState {
  return {
    ...live,
    params: override.params,
    itemKind: 'bin',
    envelope: null,
    structure: null,
    generation: {
      ...live.generation,
      status: override.generation.status,
      mesh: override.generation.mesh,
      isDraft: override.generation.isDraft,
      progress: 0,
    },
    ui: { ...live.ui, ...NEUTRAL_POINTER_UI, splitPieceMeshes: override.splitPieceMeshes },
  };
}

/**
 * A store view of the live store under `override`. The merged state keeps its
 * identity until either side changes, so selectors without `useShallow`
 * (`(s) => s`) do not loop.
 */
export function createDisplayedDesignerApi(source: {
  readonly getOverride: () => DisplayedOverride;
  readonly subscribe: (listener: () => void) => () => void;
}): DisplayedDesignerApi {
  let lastLive: DesignerState | null = null;
  let lastOverride: DisplayedOverride | null = null;
  let merged: DesignerState | null = null;

  const getState = (): DesignerState => {
    const live = useDesignerStore.getState();
    const override = source.getOverride();
    if (merged === null || live !== lastLive || override !== lastOverride) {
      lastLive = live;
      lastOverride = override;
      merged = mergeDisplayed(live, override);
    }
    return merged;
  };

  return {
    getState,
    getInitialState: getState,
    subscribe: (listener) => {
      let previous = getState();
      const notify = (): void => {
        const next = getState();
        if (next === previous) return;
        const before = previous;
        previous = next;
        listener(next, before);
      };
      const stopLive = useDesignerStore.subscribe(notify);
      const stopOverride = source.subscribe(notify);
      return () => {
        stopLive();
        stopOverride();
      };
    },
  };
}
