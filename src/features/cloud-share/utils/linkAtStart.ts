import {
  getCloudShareIdFromURL,
  getLayoutLinkFromURL,
  getPlanLinkFromURL,
  getSharedLayoutFromURL,
} from '@/core/storage';
import type { LayoutImport } from '@/core/storage';

interface LinkAtStart {
  readonly shareResult: LayoutImport | null;
  readonly planLink: string | null;
  readonly layoutLink: string | null;
  readonly cloudShareId: string | null;
}

let link: LinkAtStart | null = null;

function readLink(): LinkAtStart {
  const shareResult = getSharedLayoutFromURL();
  return {
    shareResult,
    planLink: getPlanLinkFromURL(),
    layoutLink: getLayoutLinkFromURL(),
    cloudShareId: shareResult ? null : getCloudShareIdFromURL(),
  };
}

export function linkAtStart(): LinkAtStart {
  return (link ??= readLink());
}

const closedShares = new Set<string>();

export function closeShare(shareId: string): void {
  closedShares.add(shareId);
}

export function isShareClosed(shareId: string): boolean {
  return closedShares.has(shareId);
}
