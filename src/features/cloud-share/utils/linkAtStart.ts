import {
  getCloudShareIdFromURL,
  getLayoutLinkFromURL,
  getPlanLinkFromURL,
  getSharedLayoutFromURL,
} from '@/core/storage';
import type { LayoutImport } from '@/core/storage';
import type { LayoutEntry } from '@/core/types';
import { isOwnedShare } from '@/features/cloud-share/utils/cloudShare';

export interface LinkInURL {
  readonly shareResult: LayoutImport | null;
  readonly planLink: string | null;
  readonly layoutLink: string | null;
  readonly cloudShareId: string | null;
}

let link: LinkInURL | null = null;

export function readLink(): LinkInURL {
  const shareResult = getSharedLayoutFromURL();
  return {
    shareResult,
    planLink: getPlanLinkFromURL(),
    layoutLink: getLayoutLinkFromURL(),
    cloudShareId: shareResult ? null : getCloudShareIdFromURL(),
  };
}

export function linkAtStart(): LinkInURL {
  return (link ??= readLink());
}

const closedShares = new Set<string>();

export function closeShare(shareId: string): void {
  closedShares.add(shareId);
}

export function closeOwnLinkAtStart(entries: readonly LayoutEntry[]): void {
  const { cloudShareId } = linkAtStart();
  if (cloudShareId !== null && isOwnedShare(entries, cloudShareId)) closeShare(cloudShareId);
}

export function isShareClosed(shareId: string): boolean {
  return closedShares.has(shareId);
}
