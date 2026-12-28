import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  baseOf,
  isStoredCopy,
  noteOpenLayoutSaved,
  noteOpenLayoutWrite,
  queueLibraryWrite,
  readOpenLayout,
  savedLaterCopy,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useToastStore,
  withOpenEntry,
} from '@/core/store';
import type { OpenLayoutRead } from '@/core/store';
import { setStoredLibrary } from '@/core/store/library';
import { saveLayoutWithMetadata } from '@/core/storage';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import { isRealLayoutId } from '@/core/constants';
import { scheduleIdleCallback, cancelIdleCallback } from '@/shared/utils';
import { err, isErr, ok, getUserMessage, isRetryable, storageUnavailable } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import type { Layout, LayoutId } from '@/core/types';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { captureException, trackLayoutSaveFailure } from '@/shared/analytics/posthog';
import { saveBeforeReload } from '@/shared/pwa/saveBeforeReload';
import type { EditSaver } from '@/shared/pwa/saveBeforeReload';
import type { SaveStatus } from '@/shared/types/saveStatus';
import { useBeforeUnloadGuard } from './useBeforeUnloadGuard';
import { keepClosedCopyAside, saveAfterCatchUp } from './openLayoutCatchUp';

export type { SaveStatus };

const SAVE_DEBOUNCE_MS = 1000;
const SAVED_DISPLAY_MS = 2500;
// Maximum time to wait for idle before forcing save (ensures data isn't lost)
const IDLE_TIMEOUT_MS = 2000;
// The last delay repeats until a save lands: a full disk only recovers when
// the maker frees space, which can take any amount of time.
const RETRY_DELAYS_MS = [2000, 5000, 15000, 30000, 60000] as const;
const SAVE_FAILED_TOAST_KEY = 'layout-save-failed';

type SaveTrigger = 'edit' | 'retry';

interface SavedLayout {
  readonly id: LayoutId | null;
  readonly layout: Layout;
}

interface LayoutSaver {
  schedule: () => void;
  retryNow: () => void;
  /** Saves again after the user ended a conflict with another tab's save. */
  resume: () => void;
  /** Writes an edit that still waits, as an {@link EditSaver}. */
  flush: EditSaver;
  /** Whether storage holds the open layout as it is now. */
  isSaved: () => boolean;
  dispose: () => void;
}

function reportSaveCrash(error: unknown): void {
  captureException(error instanceof Error ? error : new Error(String(error)), {
    source: 'layout_autosave',
  });
}

async function writeNewest(
  savingLayoutId: LayoutId,
  read: OpenLayoutRead
): Promise<Result<Layout | null, StorageError>> {
  if (isAppDataCleared()) return ok(null);
  const { library } = useLibraryStore.getState();
  if (!library.entries.some((entry) => entry.id === savingLayoutId)) return ok(null);
  const open = readOpenLayout();
  const newest = open.id === savingLayoutId ? open : read;
  if (savedLaterCopy(newest)) return ok(null);
  if (isStoredCopy(newest)) return ok(newest.layout);
  noteOpenLayoutWrite(newest);
  const closed = newest !== open;
  // The library entry of a closed layout can move on to another tab's save.
  const base = closed ? baseOf(newest) : null;
  const saved =
    base !== null
      ? await saveLayoutWithMetadata(savingLayoutId, newest.layout, library, {
          baseModifiedAt: base,
        })
      : await saveLayoutWithMetadata(savingLayoutId, newest.layout, library);
  if (isErr(saved)) {
    // Another tab saved a layout that this tab no longer shows, so this copy
    // cannot be written and nobody is here to choose between the two.
    if (saved.error.code === 'STORAGE_NEWER_COPY' && closed) {
      await keepClosedCopyAside(savingLayoutId, newest.layout);
      return ok(null);
    }
    return saved;
  }
  noteOpenLayoutSaved(newest);
  setStoredLibrary(
    closed ? withOpenEntry(saved.value.library) : saved.value.library,
    (id) => id === savingLayoutId
  );
  return ok(newest.layout);
}

/**
 * Saves the newest copy of the layout that `read` saw: the open layout as it
 * is at this save's turn, or `read` itself when that layout is closed. Resolves
 * to the copy it saved, or to `ok(null)` when there is nothing to save: the
 * layout left the library, or a write ahead in the queue saved a later copy.
 * A save that finds another tab's later save in storage catches up to it
 * first, and fails with `STORAGE_NEWER_COPY` when this tab has edits that
 * the other save does not hold.
 */
async function writeLayout(
  savingLayoutId: LayoutId,
  read: OpenLayoutRead
): Promise<Result<Layout | null, StorageError>> {
  try {
    return await queueLibraryWrite(() => saveAfterCatchUp(() => writeNewest(savingLayoutId, read)));
  } catch (error: unknown) {
    reportSaveCrash(error);
    return err(storageUnavailable('indexedDB', error));
  }
}

function isConflict(error: StorageError, layoutId: LayoutId): boolean {
  return (
    error.code === 'STORAGE_NEWER_COPY' && useLayoutConflictStore.getState().layoutId === layoutId
  );
}

function addFailureToast(message: string, duration: number | undefined): void {
  useToastStore
    .getState()
    .addToast({ message, type: 'error', duration, key: SAVE_FAILED_TOAST_KEY });
}

function dismissFailureToast(): void {
  const { toasts, removeToast } = useToastStore.getState();
  for (const toast of toasts) {
    if (toast.key === SAVE_FAILED_TOAST_KEY) removeToast(toast.id);
  }
}

/**
 * Writes the open layout one save at a time, and retries a failed save until
 * one lands. Each save reads the layout and its id from the store as it starts,
 * so a retry writes the current edits, under the id they belong to.
 */
function createLayoutSaver(
  onStatus: (status: SaveStatus) => void,
  onSaved: (saved: SavedLayout) => void
): LayoutSaver {
  let debounceTimer: number | undefined;
  let idleHandle: number | undefined;
  let retryTimer: number | undefined;
  let savedTimer: number | undefined;
  let running: Promise<void> | null = null;
  let queued: SaveTrigger | null = null;
  let lastSaved: SavedLayout | null = null;
  let failedRead: OpenLayoutRead | null = null;
  let writing: OpenLayoutRead | null = null;
  let closedWhileWriting: Layout | null = null;
  const closedCopies = new Map<LayoutId, OpenLayoutRead>();
  // An edit restarts the debounce in an effect, so a flush can come before that.
  let lastSeen: Layout | null = null;
  let failureCount = 0;
  let hasShownError = false;
  let conflicted = false;
  let disposed = false;

  // TypeScript keeps `disposed` narrowed to false across an await; a call
  // reads the live value.
  const isDisposed = (): boolean => disposed;
  const lastLayoutOf = (read: OpenLayoutRead): Layout => closedWhileWriting ?? read.layout;

  const stopWatching = useLayoutStore.subscribe((state, previous) => {
    const closedId = previous.activeLayoutId;
    if (state.activeLayoutId === closedId || closedId === null) return;
    if (failedRead?.id === closedId) {
      closedCopies.set(closedId, { ...failedRead, layout: previous.layout });
      failedRead = null;
    } else if (writing?.id === closedId) {
      closedWhileWriting = previous.layout;
    }
  });

  function cancelPendingSave(): void {
    window.clearTimeout(debounceTimer);
    debounceTimer = undefined;
    if (idleHandle !== undefined) cancelIdleCallback(idleHandle);
    idleHandle = undefined;
  }

  function start(trigger: SaveTrigger): void {
    if (disposed) return;
    // Two writes of one layout can finish out of order, and then the older one
    // stays in storage. A save asked for meanwhile runs next, with newer state.
    if (running) {
      queued = queued === 'edit' ? 'edit' : trigger;
      return;
    }
    running = run(trigger);
  }

  async function run(trigger: SaveTrigger): Promise<void> {
    let next: SaveTrigger | null = trigger;
    while (next && !isDisposed()) {
      await attempt(next).catch(reportSaveCrash);
      next = queued;
      queued = null;
    }
    // Here and not in a `finally`: a save asked for in between would stay queued.
    running = null;
  }

  async function saveClosedCopies(): Promise<StorageError | null> {
    let failure: StorageError | null = null;
    for (const [id, copy] of [...closedCopies]) {
      if (useLayoutStore.getState().activeLayoutId === id) {
        closedCopies.delete(id);
        await keepClosedCopyAside(id, copy.layout);
        continue;
      }
      const result = await writeLayout(id, copy);
      if (isDisposed()) return null;
      if (isErr(result)) failure = result.error;
      else closedCopies.delete(id);
    }
    return failure;
  }

  async function attempt(trigger: SaveTrigger): Promise<void> {
    const saveOpen = isRealLayoutId(useLayoutStore.getState().activeLayoutId);
    if (!saveOpen && closedCopies.size === 0) return;

    window.clearTimeout(retryTimer);
    retryTimer = undefined;
    const closedFailure = await saveClosedCopies();
    if (isDisposed()) return;

    const read = readOpenLayout();
    const savingLayoutId = read.id;
    if (!isRealLayoutId(savingLayoutId)) {
      if (closedFailure) handleFailure(closedFailure, trigger);
      else handleNothingToSave();
      return;
    }

    writing = read;
    closedWhileWriting = null;
    const result = await writeLayout(savingLayoutId, read);
    writing = null;
    if (isDisposed()) return;

    if (isErr(result) && isConflict(result.error, savingLayoutId)) {
      failedRead = null;
      handleConflict();
      return;
    }
    if (isErr(result)) {
      if (useLayoutStore.getState().activeLayoutId === savingLayoutId) {
        failedRead = read;
      } else {
        closedCopies.set(savingLayoutId, { ...read, layout: lastLayoutOf(read) });
      }
      handleFailure(result.error, trigger);
      return;
    }
    failedRead = null;

    if (closedFailure) {
      handleFailure(closedFailure, trigger);
    } else if (result.value === null) {
      handleNothingToSave();
    } else if (useLayoutStore.getState().activeLayoutId === savingLayoutId) {
      handleSuccess(savingLayoutId, result.value);
    } else if (failureCount === 0) {
      // The user switched layouts during the save. The status follows the open layout.
      onStatus('idle');
    }
  }

  function handleSuccess(savingLayoutId: LayoutId, layout: Layout): void {
    failureCount = 0;
    hasShownError = false;
    dismissFailureToast();

    // Track layout snapshot for ML telemetry (rate-limited internally)
    mlTracking.trackSnapshot('save');

    lastSaved = { id: savingLayoutId, layout };
    onSaved(lastSaved);
    onStatus('saved');
    window.clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => {
      onStatus('idle');
    }, SAVED_DISPLAY_MS);
  }

  // A dialog asks which copy to keep. Until then this tab writes nothing.
  function handleConflict(): void {
    conflicted = true;
    window.clearTimeout(savedTimer);
    onStatus('error');
  }

  // The layout is deleted, or a later copy of it is in storage, so the failures
  // of its earlier saves are over.
  function handleNothingToSave(): void {
    failureCount = 0;
    hasShownError = false;
    dismissFailureToast();
    onStatus('idle');
  }

  function handleFailure(error: StorageError, trigger: SaveTrigger): void {
    failureCount++;
    // Retries stay out of analytics: one runs every minute for as long as the
    // disk stays full.
    if (trigger === 'edit') {
      trackLayoutSaveFailure(error.code, error.message, failureCount);
    }
    // A save that succeeded just before this queued one started a timer back to idle.
    window.clearTimeout(savedTimer);
    onStatus('error');

    const message = getUserMessage(error);
    if (failureCount >= 3 && !hasShownError) {
      hasShownError = true;
      addFailureToast(message, 0);
    } else if (!hasShownError && failureCount === 1) {
      // A retryable error usually clears on the next retry, so its toast auto-dismisses.
      addFailureToast(message, isRetryable(error.code) ? undefined : 0);
    }

    const delay = RETRY_DELAYS_MS[Math.min(failureCount, RETRY_DELAYS_MS.length) - 1];
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined;
      start('retry');
    }, delay);
  }

  return {
    schedule(): void {
      lastSeen = useLayoutStore.getState().layout;
      cancelPendingSave();
      window.clearTimeout(savedTimer);
      if (!isRealLayoutId(useLayoutStore.getState().activeLayoutId)) return;

      debounceTimer = window.setTimeout(() => {
        debounceTimer = undefined;
        // While a save is failed, the header keeps saying so until one lands.
        if (failureCount === 0) onStatus('saving');

        // Schedule storage operations during browser idle time to improve INP
        idleHandle = scheduleIdleCallback(
          () => {
            idleHandle = undefined;
            start('edit');
          },
          { timeout: IDLE_TIMEOUT_MS }
        );
      }, SAVE_DEBOUNCE_MS);
    },

    retryNow(): void {
      if (failureCount > 0) start('retry');
    },

    resume(): void {
      if (!conflicted) return;
      conflicted = false;
      start('retry');
    },

    flush(): Promise<boolean> | null {
      const { layout } = useLayoutStore.getState();
      const waiting =
        debounceTimer !== undefined || idleHandle !== undefined || layout !== lastSeen;
      lastSeen = layout;
      cancelPendingSave();
      if (waiting) start('edit');
      else if (retryTimer !== undefined) start('retry');
      if (running) return running.then(() => failureCount === 0 && !conflicted);
      return conflicted ? Promise.resolve(false) : null;
    },

    isSaved(): boolean {
      const { layout, activeLayoutId } = useLayoutStore.getState();
      return (
        closedCopies.size === 0 && lastSaved?.layout === layout && lastSaved.id === activeLayoutId
      );
    },

    dispose(): void {
      disposed = true;
      stopWatching();
      cancelPendingSave();
      window.clearTimeout(retryTimer);
      window.clearTimeout(savedTimer);
    },
  };
}

/**
 * Auto-save hook for the multi-layout system. Saves the active layout to its
 * storage key and updates the library entry, retries a failed save until one
 * lands, and asks before the tab unloads while an edit is not saved.
 * Returns the current save status for UI display.
 */
export function useAutoSave(): SaveStatus {
  const { layout, activeLayoutId } = useLayoutStore(
    useShallow((state) => ({
      layout: state.layout,
      activeLayoutId: state.activeLayoutId,
    }))
  );

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saved, setSaved] = useState<SavedLayout>(() => ({ id: activeLayoutId, layout }));
  const saverRef = useRef<LayoutSaver | null>(null);

  // A layout that was just opened is its stored copy until it is edited.
  if (saved.id !== activeLayoutId) {
    setSaved({ id: activeLayoutId, layout });
  }
  const savedLayout = saved.id === activeLayoutId ? saved.layout : layout;
  const failed = saveStatus === 'error';
  const isSaved = useCallback(() => saverRef.current?.isSaved() ?? false, []);
  useBeforeUnloadGuard(
    failed || (isRealLayoutId(activeLayoutId) && layout !== savedLayout),
    isSaved
  );

  useEffect(() => {
    const saver = createLayoutSaver(setSaveStatus, setSaved);
    saverRef.current = saver;
    const stopResuming = useLayoutConflictStore.subscribe((state, previous) => {
      if (previous.layoutId !== null && state.layoutId === null) saver.resume();
    });
    const stopFlushing = saveBeforeReload(saver.flush);
    return () => {
      stopResuming();
      stopFlushing();
      saver.dispose();
      saverRef.current = null;
    };
  }, []);

  // The saver reads the layout from the store when it writes, so this effect
  // only has to restart the debounce on each change.
  useEffect(() => {
    saverRef.current?.schedule();
  }, [layout, activeLayoutId]);

  useEffect(() => {
    if (!failed) return;
    const retryNow = (): void => saverRef.current?.retryNow();
    window.addEventListener('focus', retryNow);
    window.addEventListener('online', retryNow);
    return () => {
      window.removeEventListener('focus', retryNow);
      window.removeEventListener('online', retryNow);
    };
  }, [failed]);

  return saveStatus;
}
