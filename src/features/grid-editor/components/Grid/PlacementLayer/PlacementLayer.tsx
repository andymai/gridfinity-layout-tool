import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getCellSizeY } from '@/core/constants';
import {
  useHalfGridModeStore,
  useInteractionStore,
  useLayoutStore,
  useSelectionStore,
} from '@/core/store';
import type { Placement, PlacementLink } from '@/core/store/interaction';
import { effectiveGridUnitMmY } from '@/core/types';
import type { Coord } from '@/core/types';
import { useTranslation } from '@/i18n';
import { useGridTemplate } from '@/shared/hooks';
import { isInsideDrawer, useShownDrawer } from '@/shared/hooks/useShownDrawer';
import { isFormControlTarget, isTextEntryTarget } from '@/shared/utils/formControlTarget';
import { useGridCoords } from '../../../hooks/useGridCoords';
import { usePlacementActions } from '../../../hooks/usePlacementActions';
import type { PlacementActions } from '../../../hooks/usePlacementActions';
import {
  checkGhost,
  ghostUnderPointer,
  linkTargetAt,
  restsOnLastDrop,
} from '../../../utils/placement';
import { GhostBin } from '../GhostBin';

// StrictMode unmounts and mounts again at once, so an unmount ends placement
// only when no layer is back by the next task.
let mountedLayers = 0;

function stepNow(): number {
  return useHalfGridModeStore.getState().halfGridMode ? 0.5 : 1;
}

function handleKey(e: KeyboardEvent, actions: PlacementActions): boolean {
  const { target } = e;
  if (isTextEntryTarget(target)) return false;
  if (target instanceof Element && target.closest('[role="dialog"], [role="menu"]')) return false;
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const onControl = isFormControlTarget(target) || target instanceof HTMLButtonElement;
  const step = stepNow();
  switch (e.key) {
    case 'Escape':
      actions.finish();
      return true;
    case 'Enter':
      if (onControl) return false;
      actions.drop(undefined, 'next');
      return true;
    case 'r':
    case 'R':
      actions.turn();
      return true;
    case 'ArrowLeft':
      if (onControl) return false;
      actions.nudge(-step, 0);
      return true;
    case 'ArrowRight':
      if (onControl) return false;
      actions.nudge(step, 0);
      return true;
    case 'ArrowUp':
      if (onControl) return false;
      actions.nudge(0, step);
      return true;
    case 'ArrowDown':
      if (onControl) return false;
      actions.nudge(0, -step);
      return true;
    default:
      return false;
  }
}

function linkAt(placement: Placement, cell: Coord): PlacementLink | null {
  if (placement.drag !== true || placement.request.designId === undefined) return null;
  const { layout } = useLayoutStore.getState();
  const { activeLayerId } = useSelectionStore.getState();
  return linkTargetAt(layout, activeLayerId, cell, stepNow(), placement.ghost);
}

function releaseDrag(cell: Coord | null, actions: PlacementActions): void {
  const now = useInteractionStore.getState().placement;
  if (now === null) return;
  if (cell !== null) {
    const link = linkAt(now, cell);
    if (link?.fits === true && actions.link(link.binId)) return;
    const { drawer } = useLayoutStore.getState().layout;
    const at = ghostUnderPointer(cell, now.ghost, drawer, stepNow());
    // The bar said that this bin cannot take the design; a shape's empty cell over it would still drop.
    if (link !== null) useInteractionStore.getState().setPlacementGhost(at);
    else if (actions.drop(at)) {
      actions.finish();
      return;
    }
  }
  useInteractionStore.getState().endPlacementDrag();
}

interface PlacementLayerProps {
  readonly gridRef: RefObject<HTMLDivElement | null>;
  readonly cellSize: number;
  readonly gap: number;
}

/**
 * Placement mode over the grid: the ghost of the waiting design, at the
 * pointer with a mouse and wherever a finger takes it on touch. It takes every
 * press on the grid, so no bin starts a drag and no draw starts under it.
 */
export function PlacementLayer({ gridRef, cellSize, gap }: PlacementLayerProps) {
  const t = useTranslation();
  const placement = useInteractionStore((s) => s.placement);
  const { layout, gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((s) => ({
      layout: s.layout,
      gridUnitMm: s.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(s.layout),
    }))
  );
  const { activeLayerId, activeCategoryId } = useSelectionStore(
    useShallow((s) => ({ activeLayerId: s.activeLayerId, activeCategoryId: s.activeCategoryId }))
  );
  const drawer = useShownDrawer();
  const { getGridCoords } = useGridCoords(gridRef);
  const actions = usePlacementActions();
  const dragging = useRef(false);
  // A drag from the Designs tab shows its ghost only once the pointer is on the grid.
  const [pointerOn, setPointerOn] = useState(false);
  const cellSizeY = getCellSizeY(cellSize, gridUnitMm, gridUnitMmY);
  const { gridTemplateColumns, gridTemplateRows } = useGridTemplate({
    drawer,
    cellSize,
    cellSizeY,
    gap,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useInteractionStore.getState().placement === null) return;
      if (!handleKey(e, actions)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [actions]);

  useEffect(() => {
    mountedLayers += 1;
    return () => {
      mountedLayers -= 1;
      setTimeout(() => {
        if (mountedLayers === 0) useInteractionStore.getState().endPlacement();
      }, 0);
    };
  }, []);

  const heldRelease = placement?.release;
  useEffect(() => {
    const now = useInteractionStore.getState().placement;
    const held = now?.release;
    if (now === null || held === undefined) return;
    const box = gridRef.current?.getBoundingClientRect();
    const cell = box
      ? getGridCoords(box.left + held.x * box.width, box.top + held.y * box.height)
      : null;
    releaseDrag(cell, actions);
  }, [heldRelease, gridRef, getGridCoords, actions]);

  const { valid, resting } = useMemo(
    () => ({
      valid: placement !== null && checkGhost(placement, layout, activeLayerId).valid,
      resting: placement !== null && restsOnLastDrop(placement, layout),
    }),
    [placement, layout, activeLayerId]
  );
  if (placement === null) return null;

  const ghostAt = (e: ReactPointerEvent) => {
    const now = useInteractionStore.getState().placement;
    const cell = getGridCoords(e.clientX, e.clientY);
    if (now === null || cell === null) return null;
    return ghostUnderPointer(cell, now.ghost, layout.drawer, stepNow());
  };

  const { ghost, request } = placement;
  const color =
    layout.categories.find((c) => c.id === activeCategoryId)?.color ?? 'var(--color-accent)';
  const linkBin =
    placement.drag === true && placement.link?.fits === true
      ? layout.bins.find((b) => b.id === placement.link?.binId)
      : undefined;
  const ready = valid && !(placement.drag === true && placement.link?.fits === false);
  const shown =
    linkBin === undefined
      ? resting || (placement.drag === true && !pointerOn)
        ? null
        : ghost
      : { x: linkBin.x, y: linkBin.y, width: linkBin.width, depth: linkBin.depth };
  return (
    <div
      data-placement-layer
      aria-hidden="true"
      className="absolute inset-0"
      style={{
        display: 'grid',
        gridTemplateColumns,
        gridTemplateRows,
        gap: `${gap}px`,
        padding: `${gap}px`,
        zIndex: 50,
        touchAction: 'none',
        cursor: linkBin ? 'alias' : ready ? 'copy' : resting ? 'default' : 'not-allowed',
      }}
      onPointerDown={(e) => {
        // The scroll container clears the selection on a press that reaches it.
        e.stopPropagation();
        if (!e.isPrimary || e.button !== 0) return;
        // The default would focus <main>, whose ring then shows on the next key. A text field must still lose focus, or R types into it.
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        const at = ghostAt(e);
        if (at === null) return;
        if (e.pointerType === 'touch') {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          actions.move(at);
          return;
        }
        actions.drop(at);
      }}
      onPointerMove={(e) => {
        if (!e.isPrimary) return;
        const drag = useInteractionStore.getState().placement?.drag === true;
        if (e.pointerType === 'touch' && !dragging.current && !drag) return;
        const now = useInteractionStore.getState().placement;
        const cell = getGridCoords(e.clientX, e.clientY);
        if (now === null || cell === null) return;
        setPointerOn(true);
        actions.move(ghostUnderPointer(cell, now.ghost, layout.drawer, stepNow()));
        useInteractionStore.getState().setPlacementLink(linkAt(now, cell));
      }}
      onPointerLeave={() => {
        setPointerOn(false);
        useInteractionStore.getState().setPlacementLink(null);
      }}
      onPointerUp={(e) => {
        dragging.current = false;
        if (!e.isPrimary || useInteractionStore.getState().placement?.drag !== true) return;
        releaseDrag(getGridCoords(e.clientX, e.clientY), actions);
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {shown !== null && isInsideDrawer(drawer, shown) && (
        <GhostBin
          marker="data-placement-ghost"
          tone={linkBin ? 'proposed' : ready ? 'ready' : 'blocked'}
          frame={{ drawer, cellSize, cellSizeY, gap }}
          bin={{
            id: request.designId ?? 'placement',
            x: shown.x,
            y: shown.y,
            width: shown.width,
            depth: shown.depth,
            label: request.name || t('binDesigner.placeInLayout.defaultName'),
            color,
            ...(request.cellMask === undefined ? {} : { cellMask: request.cellMask }),
            ...((linkBin ?? ghost).halfTurned === true ? { halfTurned: true } : {}),
          }}
        />
      )}
    </div>
  );
}
