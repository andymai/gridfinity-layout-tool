/**
 * Hook to save a collab room's layout to its cloud share.
 *
 * In collaborative mode, changes go to Liveblocks for real-time sync.
 * This hook persists the room's layout to Vercel Blob, whoever changed it,
 * so that new viewers get the latest layout data.
 *
 * Only the share owner can trigger the sync — the delete token is passed
 * from the owner's local library store and is never stored in Liveblocks
 * shared storage where collaborators could read it.
 */

import { useEffect, useRef } from 'react';
import { useMutation, useStorage, type LiveblocksStorage } from '@/liveblocks.config';
import { updateShare } from '@/core/api/share';
import type { Layout } from '@/core/types';
import {
  claimRoomSaves,
  dropWaitingUpload,
  keepShareLayout,
  queueShareUpload,
  type ShareUpload,
} from '@/features/cloud-share/utils';
import { refusalOf } from '@/features/cloud-share/hooks/shareRefusal';
import {
  isLaterRevision,
  roomLayoutFingerprint,
  type RoomLinkStamp,
} from '@/shared/utils/roomLinkStamp';

/** Debounce delay for cloud share updates (1 second) */
const CLOUD_SYNC_DEBOUNCE_MS = 1000;

/**
 * Saves the room's layout to the share whenever it differs from what the room
 * last recorded as saved, then records the save in the room. The record lives
 * in the room, not in this browser. When the owner opens a room whose edits
 * are already on the link, nothing uploads. Edits that people made while the
 * owner was away upload on the owner's next visit.
 *
 * Only runs when deleteToken is defined (i.e., for the share owner).
 * Non-owners receive undefined and this hook becomes a no-op.
 *
 * @param shareId - The cloud share ID to sync to
 * @param deleteToken - The owner's delete token from their local library store.
 *   Pass undefined for non-owners to disable sync.
 */
export function useCloudShareAutoSync(
  shareId: string | null,
  deleteToken: string | undefined
): void {
  const roomLayout = useStorage((root) => root.layout);
  const linkFingerprint = useStorage((root) => root.metadata?.linkFingerprint);

  const mountedShareIdRef = useRef<string | null>(null);
  const pendingSaveRef = useRef<(() => void) | null>(null);
  const latestFingerprintRef = useRef<string | null>(null);
  const latestLayoutRef = useRef<Layout | null>(null);

  const recordSave = useMutation(({ storage, self }, saved: RoomLinkStamp): void => {
    if (!self.canWrite) return;
    const metadata = storage.get('metadata') as LiveblocksStorage['metadata'] | undefined;
    // Two tabs of the owner can both save; the link keeps the later write.
    if (isLaterRevision(metadata?.linkUpdatedAt, saved.linkUpdatedAt)) return;
    storage.set('metadata', { ...metadata, ...saved });
  }, []);

  useEffect(() => {
    mountedShareIdRef.current = shareId;
    return () => {
      mountedShareIdRef.current = null;
    };
  }, [shareId]);

  const roomLoaded = Boolean(roomLayout);
  useEffect(() => {
    if (!shareId || !deleteToken || !roomLoaded) return;
    return claimRoomSaves(shareId);
  }, [shareId, deleteToken, roomLoaded]);

  useEffect(() => {
    pendingSaveRef.current = null;
    latestFingerprintRef.current = null;
    latestLayoutRef.current = roomLayout ?? null;
    if (!shareId || !deleteToken || !roomLayout) return;

    const fingerprint = roomLayoutFingerprint(roomLayout);
    latestFingerprintRef.current = fingerprint;
    const upload: ShareUpload = {
      ...refusalOf({
        shareId,
        deleteToken,
        layout: roomLayout,
        openLayout: () => (mountedShareIdRef.current === shareId ? latestLayoutRef.current : null),
      }),
      key: `room:${fingerprint}`,
      send: () => updateShare(shareId, deleteToken, roomLayout),
      record: ({ lastUpdatedAt }) => {
        // A save that lands after the owner left the room must not stamp another room.
        if (mountedShareIdRef.current !== shareId) return;
        recordSave({
          linkFingerprint: fingerprint,
          ...(lastUpdatedAt ? { linkUpdatedAt: lastUpdatedAt } : {}),
        });
      },
      // After the owner leaves, the room keeps the change as unsaved, and the
      // owner's next visit saves it, so a retry would only race other tabs.
      current: () =>
        mountedShareIdRef.current === shareId && latestFingerprintRef.current === fingerprint,
    };

    // The room's record is the only "already saved" signal: another owner tab
    // can save a different layout after this one, which a per-tab memory misses.
    if (fingerprint === linkFingerprint) {
      keepShareLayout(shareId, upload);
      return;
    }

    dropWaitingUpload(shareId);
    const save = (): void => {
      pendingSaveRef.current = null;
      queueShareUpload(shareId, upload);
    };
    pendingSaveRef.current = save;
    const timer = setTimeout(save, CLOUD_SYNC_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [shareId, deleteToken, roomLayout, linkFingerprint, recordSave]);

  // When the owner leaves the room (a layout switch, or the link becomes
  // view-only), this saves a change that is still in its debounce, after any
  // upload in flight. That save lands after the room is gone and records
  // nothing in it. The room still counts the change as unsaved, so it keeps
  // the change over a joiner's copy until the owner's next visit records it.
  useEffect(() => {
    return () => {
      pendingSaveRef.current?.();
    };
  }, []);
}
