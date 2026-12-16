import { useMemo } from 'react';
import { useInteractionStore, useLayoutStore } from '@/core/store';
import type { Drawer } from '@/core/types';

/** The drawer to draw: the layout's, at the size that an edge is being dragged to. */
export function useShownDrawer(): Drawer {
  const drawer = useLayoutStore((state) => state.layout.drawer);
  const size = useInteractionStore((state) => state.drawerSizePreview);
  return useMemo(() => (size === null ? drawer : { ...drawer, ...size }), [drawer, size]);
}
