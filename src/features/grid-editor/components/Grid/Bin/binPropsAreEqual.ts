import type { Bin as BinType, Category, Drawer, ResizeHandle, BinId } from '@/core/types';

export interface BinProps {
  bin: BinType;
  category?: Category;
  drawer: Drawer;
  cellSize: number;
  gap?: number;
  isGhost: boolean;
  isSelected: boolean;
  onStartDrag: (
    binId: BinId,
    clientX: number,
    clientY: number,
    pointerId?: number,
    duplicate?: boolean,
    swapMode?: boolean
  ) => void;
  onStartResize: (binId: BinId, handle: ResizeHandle, pointerId?: number) => void;
}

/**
 * Custom comparison function for React.memo.
 * Only re-render if props that affect visual appearance change.
 */
export function binPropsAreEqual(prevProps: BinProps, nextProps: BinProps): boolean {
  const { bin: prevBin, category: prevCat, drawer: prevDrawer } = prevProps;
  const { bin: nextBin, category: nextCat, drawer: nextDrawer } = nextProps;

  // Selection/ghost state
  if (prevProps.isSelected !== nextProps.isSelected) return false;
  if (prevProps.isGhost !== nextProps.isGhost) return false;

  // Bin visual properties
  if (
    prevBin.id !== nextBin.id ||
    prevBin.x !== nextBin.x ||
    prevBin.y !== nextBin.y ||
    prevBin.width !== nextBin.width ||
    prevBin.depth !== nextBin.depth ||
    prevBin.height !== nextBin.height ||
    prevBin.label !== nextBin.label ||
    prevBin.category !== nextBin.category ||
    prevBin.notes !== nextBin.notes ||
    prevBin.linkedDesignId !== nextBin.linkedDesignId ||
    prevBin.extendToMargin !== nextBin.extendToMargin ||
    prevBin.halfTurned !== nextBin.halfTurned ||
    prevBin.cellMask !== nextBin.cellMask ||
    prevBin.locked !== nextBin.locked ||
    prevBin.printed !== nextBin.printed ||
    prevBin.slant?.angleDeg !== nextBin.slant?.angleDeg ||
    prevBin.slant?.side !== nextBin.slant?.side ||
    prevBin.slant?.endSupport !== nextBin.slant?.endSupport
  ) {
    return false;
  }

  // Overhang — compared per side rather than by reference, so a store update
  // that rebuilds the object with identical values doesn't force a repaint.
  // `enabled` and `feet` are normalized to the same defaults the renderer
  // applies (absent `enabled` reads as on, absent `feet` as off), so a value
  // that differs only by `undefined`-vs-default isn't treated as a change.
  const prevOh = prevBin.overhang;
  const nextOh = nextBin.overhang;
  if (prevOh !== nextOh) {
    if (!prevOh || !nextOh) return false;
    if (
      prevOh.left !== nextOh.left ||
      prevOh.right !== nextOh.right ||
      prevOh.front !== nextOh.front ||
      prevOh.back !== nextOh.back ||
      (prevOh.enabled ?? true) !== (nextOh.enabled ?? true) ||
      (prevOh.feet ?? false) !== (nextOh.feet ?? false)
    ) {
      return false;
    }
  }

  // Custom properties - shallow object comparison
  const prevCustom = prevBin.customProperties;
  const nextCustom = nextBin.customProperties;
  if (prevCustom !== nextCustom) {
    const prevKeys = prevCustom ? Object.keys(prevCustom) : [];
    const nextKeys = nextCustom ? Object.keys(nextCustom) : [];
    if (prevKeys.length !== nextKeys.length) return false;
    if (prevCustom && nextCustom) {
      for (const key of prevKeys) {
        if (prevCustom[key] !== nextCustom[key]) return false;
      }
    }
  }

  // Category/drawer - only compare visual-affecting properties
  if (prevCat?.id !== nextCat?.id || prevCat?.color !== nextCat?.color) return false;
  if (
    prevDrawer.width !== nextDrawer.width ||
    prevDrawer.depth !== nextDrawer.depth ||
    prevDrawer.fractionalEdgeX !== nextDrawer.fractionalEdgeX ||
    prevDrawer.fractionalEdgeY !== nextDrawer.fractionalEdgeY
  ) {
    return false;
  }

  // Cell sizing
  if (prevProps.cellSize !== nextProps.cellSize || prevProps.gap !== nextProps.gap) return false;

  return true;
}
