import type { Layout } from '@/core/types';

/**
 * Whether a baseplate export should offer to place bins in the same drawer.
 * The offer promises the drawer carries over, which holds only while the plate
 * follows the layout; a layout with bins already has its planner work started.
 */
export function shouldOfferPlacingBins(layout: Pick<Layout, 'bins' | 'baseplateParams'>): boolean {
  return layout.bins.length === 0 && layout.baseplateParams?.syncWithLayout !== false;
}
