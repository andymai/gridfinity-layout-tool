/**
 * Designer initialization hook.
 *
 * Gives the designer an active design, unless storage fails.
 * Similar to how the grid editor's initializeLayoutLibrary() works,
 * but async since we use IndexedDB.
 *
 * Flow:
 * 1. If URL has ?id=, let useDesignerUrlSync handle loading
 * 2. If URL has ?createFrom=bin, let useCreateFromBin handle it
 * 3. If no URL param and no currentDesignId, initialize:
 *    - Try to load previously active design from storage
 *    - If it can never open, create a new "Untitled Bin" design
 *    - If storage fails, keep the active design ID and report `restoreFailed`;
 *      the editor keeps an unsaved bin with no currentDesignId
 * 4. Set currentDesignId so auto-save works immediately
 *
 * Also handles when newDesign() is called (sets currentDesignId to null):
 * - Creates a new design immediately to keep auto-save working
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { designId } from '@/core/types';
import { isOk } from '@/core/result';
import {
  initializeDesigner,
  createNewDesign,
  getActiveDesignId,
  setActiveDesignId,
} from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '../store';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import {
  upsertRegistryEntry,
  registryEdgeFields,
  registryHeightFields,
  registryOverhangFields,
  registrySplitFields,
  registrySlantFields,
  registryKnifeRestFields,
} from '../store/customBinRegistry';
import { isBinDesign } from '../utils/designKind';
import { designerStartupEnded, designerStartupReset } from '../utils/designerStartup';
import type { BinParams, SavedDesign } from '../types';

/**
 * Check if URL has createFrom=bin params (handled by useCreateFromBin).
 */
function hasCreateFromBinParams(): boolean {
  const urlParams = new URLSearchParams(window.location.search);
  return urlParams.get('createFrom') === 'bin';
}

export interface DesignerInit {
  /**
   * The remembered design did not open, and the editor still holds the blank,
   * unsaved bin that it showed in its place.
   */
  restoreFailed: boolean;
  retrying: boolean;
  /**
   * Run the startup load again: open the remembered design if it loads, or a
   * new design if it can never open.
   */
  retry: () => void;
}

/**
 * Initialize the designer with an active design.
 *
 * Must be called before useAutoSave to ensure currentDesignId is set.
 * Skips initialization if URL contains a design ID (defers to useDesignerUrlSync)
 * or createFrom=bin params (defers to useCreateFromBin).
 */
export function useDesignerInit(): DesignerInit {
  const { designIdFromUrl } = useDesignerRouting();
  const currentDesignId = useDesignerStore((s) => s.currentDesignId);
  const designSession = useDesignerStore((s) => s.designSession);
  const pendingBinLink = useDesignerStore((s) => s.pendingBinLink);
  const loadDesign = useDesignerStore((s) => s.loadDesign);
  const setCurrentDesignId = useDesignerStore((s) => s.setCurrentDesignId);

  // Track if this is the first time currentDesignId became null
  // (vs. being null on mount which needs full initialization)
  const hasInitialized = useRef(false);
  const initInProgress = useRef(false);
  const [failedSession, setFailedSession] = useState<number | null>(null);
  // The session of the unsaved bin that stands in for the remembered design;
  // null once any design has an ID.
  const unopenedSession = useRef<number | null>(null);
  const [retrying, setRetrying] = useState(false);

  const markRestoreFailed = useCallback((session: number) => {
    unopenedSession.current = session;
    setFailedSession(session);
  }, []);

  const openDesign = useCallback(
    (design: SavedDesign) => {
      loadDesign(design);
      setActiveDesignId(design.id);
      if (isBinDesign(design)) syncToRegistry(design);
    },
    [loadDesign]
  );

  // The next designer has its own startup load, so the end of this one stops with it.
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      designerStartupReset();
    };
  }, []);

  useEffect(() => {
    // Skip if URL has a design ID - useDesignerUrlSync will handle it
    if (designIdFromUrl) {
      hasInitialized.current = true;
      return;
    }

    // Skip if URL has createFrom=bin params - useCreateFromBin will handle it
    if (hasCreateFromBinParams()) {
      hasInitialized.current = true;
      return;
    }

    // Skip if useCreateFromBin already set up the design (pendingBinLink is set)
    if (pendingBinLink) {
      hasInitialized.current = true;
      return;
    }

    // Skip if we already have a design loaded
    if (currentDesignId) {
      hasInitialized.current = true;
      unopenedSession.current = null;
      return;
    }

    // Prevent concurrent initialization
    if (initInProgress.current) return;
    initInProgress.current = true;

    const doInit = async () => {
      // Double-check URL params haven't been processed while we were waiting
      // (useCreateFromBin may have run and set pendingBinLink)
      const state = useDesignerStore.getState();
      if (state.pendingBinLink || state.currentDesignId) {
        hasInitialized.current = true;
        initInProgress.current = false;
        return;
      }
      const startup = !hasInitialized.current;

      if (!hasInitialized.current) {
        // First load - try to restore previous session or create new
        const result = await initializeDesigner();
        if (isOk(result)) {
          // A design that opened during a slow load, such as one from a link, stays,
          // and stays the remembered one: the load can have named another.
          const opened = useDesignerStore.getState().currentDesignId;
          if (opened === null) openDesign(result.value);
          else setActiveDesignId(designId(opened));
        } else if (getActiveDesignId() !== null) {
          // initializeDesigner clears the ID only when the design can never
          // open, so an ID that is still set names a design that did not open.
          markRestoreFailed(state.designSession);
        }
      } else if (unopenedSession.current !== state.designSession) {
        // newDesign() was called - create a fresh design. With the session of
        // the failed restore, a URL change ran this, and that bin stays as is.
        const result = await createNewDesign();
        if (isOk(result)) {
          const design = result.value;
          // Only set the ID, params are already reset by newDesign()
          setCurrentDesignId(design.id);
          setActiveDesignId(design.id);
          if (isBinDesign(design)) syncToRegistry(design);
        } else if (unopenedSession.current !== null) {
          // The new bin cannot save either, so Retry comes back for it.
          markRestoreFailed(state.designSession);
        }
      }
      hasInitialized.current = true;
      initInProgress.current = false;
      if (startup && open.current) designerStartupEnded();
    };

    void doInit();
    // designSession is here because newDesign() on an editor that has no
    // design ID (after a failed startup load) changes only the session.
  }, [
    designIdFromUrl,
    currentDesignId,
    designSession,
    pendingBinLink,
    openDesign,
    setCurrentDesignId,
    markRestoreFailed,
  ]);

  const retry = useCallback(() => {
    const session = useDesignerStore.getState().designSession;
    setRetrying(true);
    void initializeDesigner().then((result) => {
      setRetrying(false);
      const state = useDesignerStore.getState();
      // A design that the user opened or started meanwhile stays in the editor.
      if (isOk(result) && state.designSession === session && state.currentDesignId === null) {
        openDesign(result.value);
      }
    });
  }, [openDesign]);

  return {
    restoreFailed: failedSession === designSession && currentDesignId === null,
    retrying,
    retry,
  };
}

function syncToRegistry(design: SavedDesign & { params: BinParams }): void {
  upsertRegistryEntry({
    id: design.id,
    name: design.name,
    width: design.params.width,
    depth: design.params.depth,
    height: design.params.height,
    ...registryEdgeFields(design.params),
    ...registryHeightFields(design.params),
    ...registryOverhangFields(design.params),
    ...registrySplitFields(design.params),
    ...registrySlantFields(design.params),
    ...registryKnifeRestFields(design.params),
    updatedAt: design.updatedAt,
  });
}
