import {
  getCloudShareIdFromURL,
  getLayoutLinkFromURL,
  getPlanLinkFromURL,
  getSharedLayoutFromURL,
} from '@/core/storage';
import type { LayoutImport } from '@/core/storage';
import { useLibraryStore } from '@/core/store/library';
import type { SharedPreviewData } from '@/core/store/sharedPreview';
import type { Layout } from '@/core/types';
import { hashDesignContent } from '@/shared/utils/binParamsHash';
import { isRecord } from '@/shared/utils/isRecord';
import { isOwnedShare } from '@/features/cloud-share/utils/cloudShare';

const CLOSED_LINKS_KEY = 'gridfinity-closed-links';

export interface LinkInURL {
  readonly shareResult: LayoutImport | null;
  readonly planLink: string | null;
  readonly layoutLink: string | null;
  readonly cloudShareId: string | null;
  readonly hash: string | null;
}

let link: LinkInURL | null = null;
const closedLinks = new Set(storedClosedLinks());
const hashOfPreview = new WeakMap<Layout, string>();

function storedClosedLinks(): string[] {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(CLOSED_LINKS_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((item) => typeof item === 'string') : [];
  } catch {
    // Blocked storage or bad JSON counts as no closed links.
    return [];
  }
}

function storeClosedLinks(): void {
  try {
    sessionStorage.setItem(CLOSED_LINKS_KEY, JSON.stringify([...closedLinks]));
  } catch {
    // Without storage, the set in memory lasts until the next reload.
  }
}

export function readLink(): LinkInURL {
  const shareResult = getSharedLayoutFromURL();
  const planLink = getPlanLinkFromURL();
  const layoutLink = getLayoutLinkFromURL();
  const hasHashLink = shareResult !== null || planLink !== null || layoutLink !== null;
  return {
    shareResult,
    planLink,
    layoutLink,
    cloudShareId: shareResult ? null : getCloudShareIdFromURL(),
    hash: hasHashLink ? window.location.hash : null,
  };
}

export function readRequestedLink(): LinkInURL {
  const requested = readLink();
  let reopened = false;
  for (const name of [requested.cloudShareId, requested.hash]) {
    if (name !== null && closedLinks.delete(hashDesignContent(name))) reopened = true;
  }
  if (reopened) storeClosedLinks();
  if (requested.hash !== null) markEntryRead();
  return requested;
}

function markEntryRead(): void {
  const state: unknown = window.history.state;
  window.history.replaceState({ ...(isRecord(state) ? state : {}), isLinkRead: true }, '');
}

export function isEntryRead(): boolean {
  const state: unknown = window.history.state;
  return isRecord(state) && state.isLinkRead === true;
}

export function linkAtStart(): LinkInURL {
  return (link ??= readRequestedLink());
}

export function returnToLink(): boolean {
  const next = readLink();
  if (next.hash === null) {
    const { entries } = useLibraryStore.getState().library;
    if (next.cloudShareId === null || isOwnedShare(entries, next.cloudShareId)) return false;
  }
  link = next;
  return true;
}

export function closePreviewLink(preview: SharedPreviewData | null): void {
  const shareIdOrHash = preview?.cloudShareId ?? previewHash(preview?.layout);
  if (shareIdOrHash === null) return;
  closedLinks.add(hashDesignContent(shareIdOrHash));
  storeClosedLinks();
}

export function isLinkClosed(shareIdOrHash: string): boolean {
  return closedLinks.has(hashDesignContent(shareIdOrHash));
}

export function rememberPreviewHash(layout: Layout, hash: string): void {
  hashOfPreview.set(layout, hash);
}

export function previewHash(layout: Layout | undefined): string | null {
  return (layout && hashOfPreview.get(layout)) ?? null;
}
