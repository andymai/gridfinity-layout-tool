import { useMemo } from 'react';
import { useInteractionStore, useLayoutStore } from '@/core/store';
import type { Bin, Drawer } from '@/core/types';

/** The drawer to draw: the layout's, at the size that an edge is being dragged to. */
export function useShownDrawer(): Drawer {
  const drawer = useLayoutStore((state) => state.layout.drawer);
  const size = useInteractionStore((state) => state.drawerSizePreview);
  return useMemo(() => (size === null ? drawer : { ...drawer, ...size }), [drawer, size]);
}

/**
 * CSS Grid counts a negative row from the far end and places row 0 itself, so
 * anything past a dragged edge would show on the wrong cells.
 */
export function isInsideDrawer(
  drawer: Pick<Drawer, 'width' | 'depth'>,
  rect: Pick<Bin, 'x' | 'y' | 'width' | 'depth'>
): boolean {
  return rect.x + rect.width <= drawer.width && rect.y + rect.depth <= drawer.depth;
}
