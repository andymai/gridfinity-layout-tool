import { useCallback, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  baseOf,
  isStoredCopy,
  noteOpenLayoutSaved,
  noteOpenLayoutWrite,
  pulledSince,
  queueLibraryWrite,
  readOpenLayout,
  savedLaterCopy,
  storedCopyOf,
  useLayoutConflictStore,
  useLayoutStore,
  useLibraryStore,
  useToastStore,
  withDeletedOpenEntry,
  withOpenEntry,
} from '@/core/store';
import type { OpenLayoutRead } from '@/core/store';
import { setStoredLibrary } from '@/core/store/library';
import { noteEntryTimeKept } from '@/core/store/openLayoutSaves';
import { saveLayoutWithMetadata } from '@/core/storage';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import { isRealLayoutId } from '@/core/constants';
import { scheduleIdleCallback, cancelIdleCallback } from '@/shared/utils';
import { err, isErr, ok, OK, getUserMessage, isRetryable, storageUnavailable } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import type { Layout, LayoutId } from '@/core/types';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { captureException, trackLayoutSaveFailure } from '@/shared/analytics/posthog';
import { saveBeforeReload } from '@/shared/pwa/saveBeforeReload';
import type { EditSaver } from '@/shared/pwa/saveBeforeReload';
import type { SaveStatus } from '@/shared/types/saveStatus';
import { useBeforeUnloadGuard } from './useBeforeUnloadGuard';
import { keepInHistory, saveAfterCatchUp } from './openLayoutCatchUp';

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
  readonly layout: Layout | null;
}

/** The last copy of a layout that closed before storage took it. */
interface ClosedCopy extends OpenLayoutRead {
  readonly id: LayoutId;
  /** Set once the stored copy is on screen again: a save would now undo the edits made there. */
  openedAgain: boolean;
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
  const library = withDeletedOpenEntry(useLibraryStore.getState().library);
  if (!library.entries.some((entry) => entry.id === savingLayoutId)) return ok(null);
  const open = readOpenLayout();
  const newest = open.id === savingLayoutId ? open : read;
  // Sync pulls a copy over the edits of a layout that is closed, so both must stay.
  if (newest !== open && pulledSince(newest)) {
    const kept = await keepInHistory(savingLayoutId, newest.layout);
    return isErr(kept) ? kept : ok(null);
  }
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
      const kept = await keepInHistory(savingLayoutId, newest.layout);
      return isErr(kept) ? kept : ok(null);
    }
    return saved;
  }
  noteOpenLayoutSaved(newest);
  // A copy that closed during this save still names the save before it as its base.
  if (newest.base !== null && useLayoutStore.getState().activeLayoutId !== savingLayoutId) {
    noteEntryTimeKept(savingLayoutId, newest.base, saved.value.entry.modifiedAt);
  }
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
  // The open layout, while a save of it runs or is failed.
  let unsavedId: LayoutId | null = null;
  const closedCopies = new Set<ClosedCopy>();
  // An edit restarts the debounce in an effect, so a flush can come before that.
  let lastSeen: Layout | null = null;
  let failureCount = 0;
  let hasShownError = false;
  let conflicted = false;
  let disposed = false;

  // TypeScript keeps `disposed` narrowed to false across an await; a call
  // reads the live value.
  const isDisposed = (): boolean => disposed;

  const stopWatching = useLayoutStore.subscribe(({ activeLayoutId }, previous) => {
    const closedId = previous.activeLayoutId;
    if (activeLayoutId === closedId) return;
    for (const copy of closedCopies) if (copy.id === activeLayoutId) copy.openedAgain = true;
    if (closedId === null || closedId !== unsavedId) return;
    unsavedId = null;
    const { readAt, readTime } = readOpenLayout();
    const base = useLibraryStore.getState().getEntry(closedId)?.modifiedAt ?? null;
    const copy = { id: closedId, layout: previous.layout, readAt, readTime, base };
    if (!isStoredCopy(copy)) closedCopies.add({ ...copy, openedAgain: false });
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

  async function saveClosedCopy(copy: ClosedCopy): Promise<Result<unknown, StorageError>> {
    const isOpenedAgain = (): boolean => copy.openedAgain;
    if (!isOpenedAgain()) {
      const written = await writeLayout(copy.id, copy);
      // A layout that opens while the write waits for its turn is written as it is open.
      if (isErr(written) || !isOpenedAgain()) return written;
    }
    return queueLibraryWrite(({ entries }) =>
      entries.some(({ id }) => id === copy.id) ? keepInHistory(copy.id, copy.layout) : OK
    );
  }

  async function saveClosedCopies(): Promise<Result<Unit, StorageError>> {
    let outcome: Result<Unit, StorageError> = OK;
    // A layout that closes meanwhile joins the set, and this loop reaches it too.
    for (const copy of closedCopies) {
      const saved = await saveClosedCopy(copy);
      if (isDisposed()) return OK;
      if (isErr(saved)) outcome = saved;
      else closedCopies.delete(copy);
    }
    return outcome;
  }

  async function attempt(trigger: SaveTrigger): Promise<void> {
    const { activeLayoutId } = useLayoutStore.getState();
    unsavedId = isRealLayoutId(activeLayoutId) ? activeLayoutId : null;
    if (unsavedId === null && closedCopies.size === 0) {
      handleNothingToSave();
      return;
    }

    window.clearTimeout(retryTimer);
    retryTimer = undefined;
    const closed = await saveClosedCopies();
    if (isDisposed()) return;

    const read = readOpenLayout();
    const savingLayoutId = read.id;
    if (!isRealLayoutId(savingLayoutId)) {
      if (isErr(closed)) handleFailure(closed.error, trigger);
      else if (closedCopies.size > 0) queued ??= 'retry';
      else handleNothingToSave();
      return;
    }

    unsavedId = savingLayoutId;
    const result = await writeLayout(savingLayoutId, read);
    if (isDisposed()) return;

    if (isErr(result) && !isConflict(result.error, savingLayoutId)) {
      handleFailure(result.error, trigger);
      return;
    }
    unsavedId = null;

    if (isErr(result)) {
      handleConflict();
      return;
    }
    if (isErr(closed)) {
      handleFailure(closed.error, trigger);
      return;
    }
    if (result.value === null) {
      handleNothingToSave();
    } else if (useLayoutStore.getState().activeLayoutId === savingLayoutId) {
      handleSuccess(savingLayoutId, result.value);
    } else if (failureCount === 0 && closedCopies.size === 0) {
      // The user switched layouts during the save. The status follows the open layout.
      onStatus('idle');
    }
    // The layout closed during its save, maybe with a later edit.
    if (closedCopies.size > 0) queued ??= 'retry';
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
      const open = readOpenLayout();
      lastSeen = open.layout;
      cancelPendingSave();
      window.clearTimeout(savedTimer);
      if (!isRealLayoutId(open.id)) return;
      const isStoredCopyGone = storedCopyOf(open.id) === open.layout && !isStoredCopy(open);
      if (isStoredCopyGone) {
        lastSaved = { id: open.id, layout: null };
        onSaved(lastSaved);
      }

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
      if (closedCopies.size > 0) return false;
      if (!isRealLayoutId(activeLayoutId)) return true;
      return lastSaved?.layout === layout && lastSaved.id === activeLayoutId;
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
    failed || (isRealLayoutId(activeLayoutId) ? layout !== savedLayout : saveStatus === 'saving'),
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
