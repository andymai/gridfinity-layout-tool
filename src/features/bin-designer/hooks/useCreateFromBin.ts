/**
 * Hook to initialize the bin designer from URL parameters.
 *
 * Handles the flow when a user clicks "Create Design" on a bin in the Layout Planner:
 * 1. Detects `?createFrom=bin` URL params
 * 2. Initializes designer with the bin's dimensions and name
 * 3. Immediately saves the design and links it to the source bin
 * 4. Shows a success toast when complete
 *
 * URL format: /designer?createFrom=bin&linkBin={binId}&name={name}&width={w}&depth={d}&height={h}
 */

import { useEffect, useRef } from 'react';
import { useDesignerStore } from '../store/designer';
import { useToastStore } from '@/core/store/toast';
import { useTranslation } from '@/i18n';
import { isFractional, STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import { binId } from '@/core/types';
import type { OverhangConfig } from '@/core/types';
import { saveDesign, setActiveDesignId } from '@/features/bin-designer/storage/DesignerStorage';
import { registerDesign } from '@/features/bin-designer/store/customBinRegistry';
import { useLayoutStore } from '@/core/store/layout';
import { useMutations } from '@/shared/contexts';
import { claimDesignOrigin } from '@/core/store/designOrigin';
import { defaultsForNewDesign, setPendingMeshCache } from '@/features/bin-designer/store/helpers';
import { withSyncedLidHeight } from '@/shared/utils/lidHeightUnits';
import { hasDetachableFeet } from '@/features/bin-designer/types/base';
import { computeMatchedFootLattice } from '@/shared/utils/fractionalEdge';
import { placedCellMask } from '@/shared/utils/binShape';
import { MASK_CELLS_PER_UNIT } from '@/shared/utils/cellMask';
import { explicitBinOverhang, resolveBinOverhang } from '@/shared/utils/drawerMargin';
import { noteLentMargin } from '@/shared/utils/marginLedger';
import { overhangInDesign } from '@/shared/utils/placementTurn';

const NO_OVERHANG: OverhangConfig = { left: 0, right: 0, front: 0, back: 0 };

interface CreateFromBinParams {
  createFrom: 'bin';
  linkBin: string;
  name: string;
  width: number;
  depth: number;
  height: number;
  /** Drawer half-unit edge orientation, inferred from the layout. */
  fractionalEdgeX?: 'start' | 'end';
  fractionalEdgeY?: 'start' | 'end';
}

/**
 * Parse and validate URL parameters for creating a design from a bin.
 * Returns null if params are missing or invalid.
 */
function parseCreateFromBinParams(): CreateFromBinParams | null {
  const urlParams = new URLSearchParams(window.location.search);

  // Check if this is a createFrom=bin request
  if (urlParams.get('createFrom') !== 'bin') {
    return null;
  }

  const linkBin = urlParams.get('linkBin');
  const name = urlParams.get('name');
  const widthStr = urlParams.get('width');
  const depthStr = urlParams.get('depth');
  const heightStr = urlParams.get('height');

  // All params are required
  if (!linkBin || !name || !widthStr || !depthStr || !heightStr) {
    return null;
  }

  const width = parseFloat(widthStr);
  const depth = parseFloat(depthStr);
  const height = parseFloat(heightStr);

  // Validate numeric values
  if (
    Number.isNaN(width) ||
    Number.isNaN(depth) ||
    Number.isNaN(height) ||
    width < 0.5 ||
    depth < 0.5 ||
    height < 1
  ) {
    return null;
  }

  const parseEdge = (value: string | null): 'start' | 'end' | undefined =>
    value === 'start' || value === 'end' ? value : undefined;

  return {
    createFrom: 'bin',
    linkBin,
    name,
    width,
    depth,
    height,
    fractionalEdgeX: parseEdge(urlParams.get('fractionalEdgeX')),
    fractionalEdgeY: parseEdge(urlParams.get('fractionalEdgeY')),
  };
}

/**
 * Initialize the designer from URL parameters when creating a design from a bin.
 *
 * This hook:
 * 1. Parses createFrom=bin URL params
 * 2. Initializes designer state with dimensions and name
 * 3. Immediately saves the design to IndexedDB
 * 4. Links the design to the source bin
 * 5. Shows a success toast when complete
 *
 * Runs once on mount and cleans up URL params immediately.
 */
export function useCreateFromBin(): void {
  const handled = useRef(false);
  const t = useTranslation();
  const addToast = useToastStore((s) => s.addToast);
  const { updateBin } = useMutations();

  useEffect(() => {
    // Only process once
    if (handled.current) return;
    handled.current = true;

    const urlParams = parseCreateFromBinParams();
    if (!urlParams) return;

    // Clean URL immediately (remove createFrom params)
    const url = new URL(window.location.href);
    url.searchParams.delete('createFrom');
    url.searchParams.delete('linkBin');
    url.searchParams.delete('name');
    url.searchParams.delete('width');
    url.searchParams.delete('depth');
    url.searchParams.delete('height');
    url.searchParams.delete('fractionalEdgeX');
    url.searchParams.delete('fractionalEdgeY');
    window.history.replaceState({}, '', url.pathname + url.search);

    // Signal useDesignerInit to skip initialization
    // We set pendingBinLink temporarily to prevent race conditions
    useDesignerStore.getState().setPendingBinLink(urlParams.linkBin);

    // Enable half-bin mode if dimensions have fractional values
    const needsHalfBin = isFractional(urlParams.width) || isFractional(urlParams.depth);
    const ui = useDesignerStore.getState().ui;
    if (needsHalfBin && !ui.halfGridMode) {
      useDesignerStore.getState().toggleHalfGridMode();
    }

    // Build the bin params for saving — inherit physical units from layout store
    const designerState = useDesignerStore.getState();
    const layoutState = useLayoutStore.getState();
    // Start from a fresh bin, NOT the store's live params. Those still hold
    // whichever design was open a moment ago, so the new design silently
    // inherited that one's overhang, cutouts, lid and everything else — an
    // overhang in particular makes the bin no longer fit the footprint it was
    // created from. `defaultsForNewDesign` is what `newDesign`
    // uses, so a saved "default for new bins" style still applies.
    //
    // The half-unit edge arrives on the URL, already resolved from where the
    // source bin's half cell lands in the drawer. Left as a
    // non-manual choice so moving the bin later surfaces a mismatch warning.
    const defaults = defaultsForNewDesign();
    const source = layoutState.layout.bins.find((b) => b.id === urlParams.linkBin);
    const lattice =
      source === undefined || source.layerId === STAGING_ID
        ? {}
        : computeMatchedFootLattice(
            {
              width: urlParams.width,
              depth: urlParams.depth,
              halfSockets: defaults.base.halfSockets,
              detachableFeet: hasDetachableFeet(defaults.base),
            },
            layoutState.layout.drawer,
            [{ x: source.x, y: source.y }]
          );
    // The design takes the shape as the bin stands, so the linked bin covers the
    // same cells with no turn.
    const placed = source === undefined ? undefined : placedCellMask(source);
    const shape =
      placed !== undefined &&
      placed.cols === Math.round(urlParams.width * MASK_CELLS_PER_UNIT) &&
      placed.rows === Math.round(urlParams.depth * MASK_CELLS_PER_UNIT)
        ? placed
        : undefined;
    const plainParams = withSyncedLidHeight({
      ...defaults,
      base: { ...defaults.base, ...lattice },
      ...(shape ? { cellMask: shape } : {}),
      width: urlParams.width,
      depth: urlParams.depth,
      height: urlParams.height,
      ...(isFractional(urlParams.width) && urlParams.fractionalEdgeX
        ? { fractionalEdgeX: urlParams.fractionalEdgeX }
        : {}),
      ...(isFractional(urlParams.depth) && urlParams.fractionalEdgeY
        ? { fractionalEdgeY: urlParams.fractionalEdgeY }
        : {}),
      fractionalEdgeManualX: false,
      fractionalEdgeManualY: false,
      gridUnitMm: layoutState.layout.gridUnitMm,
      heightUnitMm: layoutState.layout.heightUnitMm,
    });
    // The placement's overhang still replaces this one at export, so the two never add up.
    // A draft gets its width from the walls it leans, which are this design's.
    const reach =
      source === undefined || source.layerId === STAGING_ID
        ? null
        : resolveBinOverhang(source, layoutState.layout, undefined, plainParams);
    const binParams =
      source === undefined || reach === null
        ? plainParams
        : {
            ...plainParams,
            overhang: overhangInDesign(
              reach,
              shape ? { ...source, halfTurned: false } : source,
              plainParams
            ),
          };

    // Set the dimensions (don't use setParams as it pushes to history)
    // We want a clean slate, not an undo state with default params
    useDesignerStore.setState((state) => ({
      params: binParams,
      designName: urlParams.name,
      currentDesignId: null, // Will be set after save
      designSession: state.designSession + 1,
      saveStatus: 'saving',
      history: { past: [], future: [] }, // Clear history for fresh start
      transactionDepth: 0,
      // The shape editor of the previous design must not stay open on these
      // params. `loadDesign` and history restore normalise the same way.
      ui: { ...state.ui, shapeEditorOpen: false, depthPromptIds: [], bodyTypeMemory: null },
    }));

    // Trigger mesh regeneration
    setPendingMeshCache(null);
    useDesignerStore.setState((state) => ({
      generation: { ...state.generation, epoch: state.generation.epoch + 1 },
    }));

    // Immediately save the design and link to the bin
    void saveDesign({
      name: urlParams.name,
      params: binParams,
      thumbnail: null, // Mesh is generating, thumbnail captured on next auto-save
      exportFileNameConfig: designerState.exportFileNameConfig,
    }).then((result) => {
      // Clear pendingBinLink regardless of outcome
      useDesignerStore.getState().clearPendingBinLink();

      if (isOk(result)) {
        const design = result.value;

        // Without this note, the overhang would read as one that the person set by hand.
        if (reach !== null && source !== undefined && explicitBinOverhang(source) === null) {
          const { overhang: previous = NO_OVERHANG } = plainParams;
          noteLentMargin(design.id, { written: binParams.overhang ?? previous, previous });
        }
        claimDesignOrigin(binId(urlParams.linkBin), design.id);
        // Set currentDesignId so auto-save works for subsequent changes
        useDesignerStore.getState().setCurrentDesignId(design.id);
        setActiveDesignId(design.id);
        useDesignerStore.getState().setSaveStatus('saved');

        // Flag that we need to capture thumbnail after mesh generation completes
        useDesignerStore.getState().setNeedsThumbnailUpdate(true);

        // Sync to custom bin registry for layout planner palette
        registerDesign(design);

        const linkResult = updateBin(binId(urlParams.linkBin), {
          linkedDesignId: design.id,
          ...(shape ? { cellMask: shape, halfTurned: false } : {}),
        });
        if (isOk(linkResult)) {
          addToast({
            message: t('binDesigner.designCreatedAndLinked'),
            type: 'success',
            duration: 4000,
          });
        } else {
          // Design saved but linking failed
          addToast({
            message: t('binDesigner.designCreatedLinkFailed'),
            type: 'error',
            duration: 5000,
          });
        }
      } else {
        // Save failed - user can continue working, save later via rename
        useDesignerStore.getState().setSaveStatus('error');
        addToast({
          message: t('binDesigner.designCreateFailed'),
          type: 'error',
          duration: 5000,
        });
      }
    });
  }, [t, addToast, updateBin]);
}
