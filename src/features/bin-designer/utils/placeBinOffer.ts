import type { Layout } from '@/core/types';

let offered = false;

export function claimPlaceBinOffer(layout: Pick<Layout, 'bins'>): boolean {
  if (offered || layout.bins.length > 0) return false;
  offered = true;
  return true;
}

export function resetPlaceBinOfferForTests(): void {
  offered = false;
}
