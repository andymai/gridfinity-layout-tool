import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { SyncKind } from './adapters/types';

/**
 * High-level sync state for the UI.
 *
 *   idle     — outbox empty, no in-flight push or pull
 *   syncing  — at least one push or pull in flight
 *   offline  — last network attempt failed; outbox waiting for connectivity
 *   error    — last attempt failed for a reason other than network
 *              (quota exceeded, permanent push give-up, etc.)
 *
 * The Settings → Account panel (PR 6) reads this directly; the
 * trigger hooks surface toast notifications based on transitions.
 * No header indicator — see `docs/plans/multi-device-sync.md`.
 */
export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';

/**
 * A pull or a sign-in merge that this device could not finish. Kept as data,
 * so that the Account tab can say it in the maker's language.
 */
export interface DeviceFailure {
  readonly kind: SyncKind;
  readonly isDeviceFull: boolean;
}

export interface SyncStatus {
  state: SyncState;
  /** Last successful manifest pull or successful push. */
  lastSyncedAt?: number;
  /** Last successful manifest pull: the device then holds the account's items. */
  lastPulledAt?: number;
  /** How many entries the outbox is currently holding. */
  pendingCount: number;
  /** Most recent error; cleared on next successful sync, unless `deviceFailure` remains. */
  lastError?: string | DeviceFailure;
  /**
   * What the last pull or sign-in merge could not put on this device. Kept apart
   * from `lastError`, which an upload clears: an upload brings no item here.
   */
  deviceFailure?: DeviceFailure;
}

interface SyncStatusActions {
  /** Engine signals it started a push or pull; idempotent. */
  beginSync: () => void;
  /**
   * Engine signals success; updates `lastSyncedAt` and clears `lastError`.
   * A pull also updates `lastPulledAt`. A push goes back to `deviceFailure`,
   * and any other source clears it.
   */
  succeed: (source?: 'pull' | 'push') => void;
  /** The pushes ended. Settles a status that none of them set, with nothing left to send. */
  settle: () => void;
  /** Engine reports a network failure (timeout, offline, 5xx). */
  reportOffline: (message?: string) => void;
  /**
   * Engine reports a non-network failure (quota, give-up, schema mismatch,
   * storage on this device).
   * Distinct from offline so the UI can show different copy.
   */
  reportError: (error: string | DeviceFailure) => void;
  /** Outbox count changed (called by the drainer / on enqueue). */
  setPendingCount: (count: number) => void;
  /** Drop everything — used on sign-out. */
  reset: () => void;
}

export const useSyncStatusStore = create<SyncStatus & SyncStatusActions>()(
  immer((set) => ({
    state: 'idle',
    pendingCount: 0,
    beginSync: () =>
      set((draft) => {
        if (draft.state !== 'syncing') draft.state = 'syncing';
      }),
    succeed: (source) =>
      set((draft) => {
        if (source !== 'push') draft.deviceFailure = undefined;
        // Single coherent transition: stay 'syncing' while the outbox still
        // has work, and only then settle. Avoids per-item flicker.
        const settled = draft.deviceFailure ? 'error' : 'idle';
        draft.state = draft.pendingCount > 0 ? 'syncing' : settled;
        draft.lastSyncedAt = Date.now();
        if (source === 'pull') draft.lastPulledAt = draft.lastSyncedAt;
        draft.lastError = draft.deviceFailure;
      }),
    settle: () =>
      set((draft) => {
        if (draft.state !== 'syncing' || draft.pendingCount > 0) return;
        draft.state = draft.deviceFailure ? 'error' : 'idle';
        draft.lastError = draft.deviceFailure;
      }),
    reportOffline: (message) =>
      set((draft) => {
        draft.state = 'offline';
        draft.lastError = message;
      }),
    reportError: (error) =>
      set((draft) => {
        draft.state = 'error';
        draft.lastError = error;
        if (typeof error !== 'string') draft.deviceFailure = error;
      }),
    setPendingCount: (count) =>
      set((draft) => {
        draft.pendingCount = Math.max(0, count);
      }),
    reset: () =>
      set((draft) => {
        draft.state = 'idle';
        draft.pendingCount = 0;
        draft.lastSyncedAt = undefined;
        draft.lastPulledAt = undefined;
        draft.lastError = undefined;
        draft.deviceFailure = undefined;
      }),
  }))
);
