/**
 * Designer → Layout Planner bin placement.
 *
 * "Place in layout" navigates to the planner with
 * `?placeBin=WxDxH&binName=...&placeDesignId=...` query params. The App-level
 * hook detects those params, puts the bin in the stash (linked to its design
 * when the registry can resolve it), starts placement mode for it, and cleans
 * up the URL. Detection runs on mount for full page loads and on popstate for
 * in-app navigation — App stays mounted across the designer/planner route
 * switch, so a mount-only effect would never see params added by
 * `navigateToPlaceInLayout`.
 */

import { useEffect } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useInteractionStore } from '@/core/store/interaction';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { useToastStore } from '@/core/store/toast';
import { commandBus, createCqrsMutations } from '@/core/cqrs';
import { isOk } from '@/core/result';
import { designId, gridUnits, heightUnits } from '@/core/types';
import type { DesignId } from '@/core/types';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { findFirstFit } from '@/shared/utils/findFirstFit';
import { binLabelFor } from '@/shared/utils/binLabel';
import { useTranslation } from '@/i18n';
import type { TFunction } from '@/i18n';
import { dispatchSyntheticPopstate, isDesignerPath } from '@/shared/hooks/useDesignerRouting';
import { trackDesignHandoff } from '@/shared/analytics/posthog/handoffEvents';
import { registerDesign, loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import { designFootprint } from '@/features/bin-designer/utils/designKind';
import type { SavedDesign } from '@/features/bin-designer/types';

/** The last design sent from the app: its registry entry is missing when storage is full. */
let sentDesign: { readonly id: DesignId; readonly height: number } | null = null;

function gridStep(): number {
  return useHalfGridModeStore.getState().halfGridMode ? 0.5 : 1;
}

/**
 * Open the Layout Planner with `design` queued for placement as a linked bin.
 */
export function navigateToPlaceInLayout(design: SavedDesign): void {
  const { width, depth, height } = designFootprint(design);
  // A design can be stored without an entry, and the planner cannot resolve a
  // placed bin's link to one.
  registerDesign(design);
  sentDesign = { id: design.id, height };
  const url = new URL(window.location.origin);
  url.searchParams.set('placeBin', `${width}x${depth}x${height}`);
  url.searchParams.set('binName', design.name);
  url.searchParams.set('placeDesignId', design.id);
  // Off the designer's address, a layout switch just pushed the layout's own, so the
  // planner's takes its place and one Back still returns to the design.
  if (isDesignerPath()) window.history.pushState(null, '', url.pathname + url.search);
  else window.history.replaceState(null, '', url.pathname + url.search);
  dispatchSyntheticPopstate();
  trackDesignHandoff('sent');
}

function placeBinFromUrl(t: TFunction): void {
  const urlParams = new URLSearchParams(window.location.search);
  const placeBin = urlParams.get('placeBin');
  if (!placeBin) return;

  // Clean the URL before placing so a re-entry (StrictMode double-effect,
  // back/forward) can never place twice.
  const url = new URL(window.location.href);
  url.searchParams.delete('placeBin');
  const binName = url.searchParams.get('binName') ?? undefined;
  url.searchParams.delete('binName');
  const designIdParam = url.searchParams.get('placeDesignId');
  const linkedId = designIdParam === null ? undefined : designId(designIdParam);
  url.searchParams.delete('placeDesignId');
  window.history.replaceState({}, '', url.pathname + url.search || '/');

  const parts = placeBin.split('x').map(Number);
  if (parts.length !== 3 || parts.some((v) => !Number.isFinite(v) || v <= 0)) {
    return;
  }
  const [wRaw, dRaw, hRaw] = parts;

  // Registry dimensions win over the URL's: the linked-mesh preview draws the
  // design's real geometry, so a placed bin must match the design, not a
  // possibly stale link.
  const ref = linkedId === undefined ? undefined : loadRegistry().find((r) => r.id === linkedId);
  // Only the URL's own height has this limit: a Workshop design can be taller.
  const isSent = linkedId === sentDesign?.id && hRaw === sentDesign?.height;
  if (ref === undefined && !isSent && hRaw > CONSTRAINTS.GRID_MAX) return;
  const width = ref?.width ?? wRaw;
  const depth = ref?.depth ?? dRaw;
  const height = heightUnits(ref?.height ?? hRaw);

  const { layout, activeLayoutId } = useLayoutStore.getState();
  const selection = useSelectionStore.getState();
  const layerId = selection.activeLayerId || layout.layers[0]?.id;
  if (!layerId) return;

  const name = binName ?? ref?.name ?? '';
  // The bin waits in the stash until placement mode drops it, so a send that
  // is never placed is not lost.
  const staged = createCqrsMutations(commandBus).addBin({
    height,
    category: selection.activeCategoryId,
    label: binLabelFor(name),
    notes: '',
    ...(ref === undefined ? {} : { linkedDesignId: ref.id }),
    layerId: STAGING_ID,
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(width),
    depth: gridUnits(depth),
  });
  if (!isOk(staged)) return;

  const fit = findFirstFit(layout, layerId, width, depth, height, {
    step: gridStep(),
    linkedDesignId: ref?.id,
    cellMask: ref?.cellMask,
  });
  if (fit === null) {
    useSelectionStore.getState().setSelectedBins([staged.value]);
    useToastStore.getState().addToast({
      message: t('binDesigner.placeInLayout.staged', {
        name: name || t('binDesigner.placeInLayout.defaultName'),
      }),
      type: 'info',
      duration: 4000,
    });
    return;
  }

  useInteractionStore.getState().startPlacement(
    {
      source: 'designer',
      layoutId: activeLayoutId,
      name,
      height,
      stashedBinId: staged.value,
      ...(ref === undefined ? {} : { designId: ref.id }),
      ...(ref?.cellMask === undefined ? {} : { cellMask: ref.cellMask }),
    },
    {
      x: fit.x,
      y: fit.y,
      width: fit.width,
      depth: fit.depth,
      ...(fit.halfTurned === true ? { halfTurned: true } : {}),
    }
  );
}

/**
 * Starts placement mode for `design` on the open layout, with the ghost at the
 * first free spot of the active layer. Nothing waits in the stash: placement
 * adds a linked bin at each drop. With `drag`, the release drops one bin.
 * Returns false, with a toast, when the layer has no free spot for it.
 */
export function startTrayPlacement(
  design: SavedDesign,
  t: TFunction,
  options?: { readonly drag?: boolean }
): boolean {
  registerDesign(design);
  const footprint = designFootprint(design);
  const ref = loadRegistry().find((r) => r.id === design.id);
  const width = ref?.width ?? footprint.width;
  const depth = ref?.depth ?? footprint.depth;
  const height = heightUnits(ref?.height ?? footprint.height);
  const { layout, activeLayoutId } = useLayoutStore.getState();
  const layerId = useSelectionStore.getState().activeLayerId || layout.layers[0]?.id;
  const fit = !layerId
    ? null
    : findFirstFit(layout, layerId, width, depth, height, {
        step: gridStep(),
        linkedDesignId: design.id,
        cellMask: ref?.cellMask,
      });
  const { drawer } = layout;
  const upright = width <= drawer.width && depth <= drawer.depth;
  const turned = depth <= drawer.width && width <= drawer.depth;
  // A full drawer can still take a drag: the drop links a bin of the design's size.
  const ghost =
    fit ??
    (options?.drag === true && layerId && (upright || turned)
      ? {
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(upright ? width : depth),
          depth: gridUnits(upright ? depth : width),
        }
      : null);
  if (ghost === null) {
    useToastStore.getState().addToast({
      message: t('designLinking.tray.noRoom', { name: design.name }),
      type: 'info',
      duration: 4000,
    });
    return false;
  }
  useInteractionStore.getState().startPlacement(
    {
      source: 'tray',
      layoutId: activeLayoutId,
      name: design.name,
      height,
      designId: design.id,
      ...(ref?.cellMask === undefined ? {} : { cellMask: ref.cellMask }),
    },
    {
      x: ghost.x,
      y: ghost.y,
      width: ghost.width,
      depth: ghost.depth,
      ...(fit?.halfTurned === true ? { halfTurned: true } : {}),
    },
    options
  );
  return true;
}

/**
 * Sends the bin described by `?placeBin` query params to the current layout:
 * into the stash, then placement mode with the ghost at the first free spot of
 * the active layer (either orientation). With no free spot it stays in the
 * stash. When `placeDesignId` resolves in the custom-bin registry, the bin is
 * linked to that design.
 */
export function usePlaceBinFromURL(): void {
  const t = useTranslation();

  useEffect(() => {
    placeBinFromUrl(t);
    const handlePopState = () => placeBinFromUrl(t);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [t]);
}
