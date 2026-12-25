/**
 * Bin Designer Zustand store.
 *
 * Composes focused slices into a single store for backward compatibility.
 * Slices live in ./slices/ and shared helpers in ./helpers.ts.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { DesignerState, SavedDesign } from '../types';
import { reconcilePublishedId } from '../sync/publishedIdReconcile';
import {
  DEFAULT_BIN_PARAMS,
  DEFAULT_GENERATION_STATE,
  DEFAULT_UI_STATE,
  DEFAULT_HISTORY,
} from '../constants';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '../utils/fileNaming';

import {
  createParamSlice,
  createCutoutSlice,
  createHistorySlice,
  createUISlice,
  createPersistenceSlice,
} from './slices';
import type { Set } from './slices/paramSlice/types';
import { syncCutoutDepths, syncLidHeightUnits, syncSlantLip, syncWallDraft } from './helpers';

export const useDesignerStore = create<DesignerState>()(
  immer((rawSet, get) => {
    // The syncs replace each value they change and never write into it: an
    // action can merge in a value held from an earlier state (settings a
    // body-type switch gives back), and immer leaves that value frozen.
    const set: Set = (fn) =>
      rawSet((state) => {
        fn(state);
        syncLidHeightUnits(state);
        syncSlantLip(state);
        syncWallDraft(state);
        syncCutoutDepths(state);
      });
    // Wrapped at composition time (not per call site) so every path that
    // turns a SavedDesign into the current design (including programmatic
    // getState().loadDesign callers that mount no hook) reconciles a
    // cached publishedId against the community API.
    const persistenceSlice = createPersistenceSlice(set);
    return {
      params: { ...DEFAULT_BIN_PARAMS },
      itemKind: 'bin',
      envelope: null,
      structure: null,
      generation: { ...DEFAULT_GENERATION_STATE },
      history: { ...DEFAULT_HISTORY },
      wasmStatus: 'unloaded',
      ui: { ...DEFAULT_UI_STATE },
      transactionDepth: 0,
      transactionSteps: 0,

      // Persistence state
      currentDesignId: null as string | null,
      designSession: 0,
      designName: 'Untitled Bin',
      lineage: null,
      saveStatus: 'idle',
      exportFileNameConfig: { ...DEFAULT_EXPORT_FILE_NAME_CONFIG },
      pendingBinLink: null as string | null,
      needsThumbnailUpdate: false,

      // Compose slices
      ...createParamSlice(set, get),
      ...createCutoutSlice(set),
      ...createHistorySlice(set, get),
      ...createUISlice(set),
      ...persistenceSlice,
      // An import's thickness prompt, a body-type switch's cleared settings, a selected or
      // hidden part and a choice about the dividers belong to the design they were made in.
      newDesign: (kind) => {
        persistenceSlice.newDesign(kind);
        set((state) => {
          state.ui.depthPromptIds = [];
          state.ui.bodyTypeMemory = null;
          state.ui.selectedPartKey = null;
          state.ui.hiddenParts = [];
          state.ui.interiorCutoutChosen = false;
        });
      },
      loadDesign: (design: SavedDesign) => {
        persistenceSlice.loadDesign(design);
        set((state) => {
          state.ui.depthPromptIds = [];
          state.ui.bodyTypeMemory = null;
          state.ui.selectedPartKey = null;
          state.ui.hiddenParts = [];
          state.ui.interiorCutoutChosen = false;
        });
        void reconcilePublishedId(design);
      },
    };
  })
);

// Re-export the test utility from helpers
export { _resetPendingMeshCache } from './helpers';
