/**
 * Lets a design switch wait for the open design's edits to reach storage
 * before it reads the next design.
 *
 * Storage reads do not wait for writes, and a write to a parent also rewrites
 * its variants, so a read that starts first can come back without the edit
 * the user just made, or a variant without its parent's change. Writes are
 * held here rather than by the autosave hook because the hook's unmount flush
 * outlives it: leaving the designer and reopening it must still wait on that
 * write.
 */

import { isOk } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { reloadAfter, saveBeforeReload } from '@/shared/pwa/saveBeforeReload';
import { designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import { loadDesign, updateDesignName } from '@/features/bin-designer/storage/DesignerStorage';
import { forgetStoredBases } from '@/features/bin-designer/storage/storedBase';
import type { BinParams, ExportFileNameConfig, SavedDesign } from '../types';

const MAX_SETTLE_ROUNDS = 5;

interface UnsavedEdit {
  readonly designId: string;
  readonly params: BinParams;
  readonly config: ExportFileNameConfig;
}

export interface HeldEdit extends UnsavedEdit {
  readonly heldAt: string;
  readonly storedWhenHeld: Promise<Result<SavedDesign, StorageError>>;
}

/** One for each kind of design, since each kind saves through its own hook. */
const openDesignFlushes = new Set<() => void>();
/** Each resolves false when its edit did not reach storage. */
const pendingWrites = new Set<Promise<boolean>>();
let heldEdit: HeldEdit | null = null;

/** Starts a write of the open design's unsaved edit, through {@link trackDesignWrite}. */
export function registerOpenDesignFlush(flush: () => void): () => void {
  openDesignFlushes.add(flush);
  saveBeforeReload(saveDesigns);
  return () => {
    openDesignFlushes.delete(flush);
  };
}

function flushOpenDesign(): void {
  for (const flush of openDesignFlushes) flush();
}

/** A failure also stops a reload until a later write of each of the `items` is stored. */
export function trackDesignWrite(write: Promise<boolean>, ...items: readonly string[]): void {
  pendingWrites.add(write);
  for (const item of items) reloadAfter(item, write);
  saveBeforeReload(saveDesigns);
  const settled = () => pendingWrites.delete(write);
  void write.then(settled, settled);
}

export const designItem = (id: string): string => `design:${id}`;
export const designNameItem = (id: string): string => `design-name:${id}`;

/** The end of the newest write of each item under way. */
const running = new Map<string, Promise<void>>();

/**
 * Runs `write` once the writes of `item` that came before it have ended. A write reads the
 * record before it stores it, so two at once could store the older edit last.
 */
export function inDesignOrder<T>(item: string, write: () => Promise<T>): Promise<T> {
  const start = async (): Promise<T> => write();
  const before = running.get(item);
  const written = before ? before.then(start) : start();
  const end = (): void => {
    if (running.get(item) === ended) running.delete(item);
  };
  const ended = written.then(end, end);
  running.set(item, ended);
  return written;
}

/** Also true for a design deleted meanwhile, which has no edit left to lose. */
export function isStoredOrGone(result: Result<unknown, StorageError>): boolean {
  return isOk(result) || result.error.code === 'STORAGE_NOT_FOUND';
}

/** Renames the open design, which shows the new name already, so a reload waits for it. */
export function renameOpenDesign(
  id: DesignId,
  name: string
): Promise<Result<SavedDesign, StorageError>> {
  const write = inDesignOrder(designItem(id), () => updateDesignName(id, name));
  reloadAfter(designNameItem(id), write.then(isStoredOrGone));
  return write;
}

/**
 * Runs `write` once every write under way has ended, earlier queued ones included,
 * and makes a design switch wait for it.
 */
export function queueDesignWrite(write: () => Promise<boolean>): Promise<boolean> {
  flushOpenDesign();
  const queued = Promise.allSettled([...pendingWrites]).then(write);
  trackDesignWrite(queued);
  return queued;
}

/**
 * Keeps an edit whose write failed after the designer closed. The store still
 * shows it, so a reopened designer would otherwise take it for stored and
 * never retry it.
 */
export function holdUnsavedEdit(edit: UnsavedEdit | HeldEdit): void {
  heldEdit =
    'heldAt' in edit
      ? edit
      : {
          ...edit,
          heldAt: new Date().toISOString(),
          storedWhenHeld: loadDesign(designId(edit.designId)),
        };
  // A designer already open on the edit retries it now; otherwise the next
  // one to open takes it.
  flushOpenDesign();
}

export function takeUnsavedEdit(): HeldEdit | null {
  const edit = heldEdit;
  heldEdit = null;
  return edit;
}

/** {@link takeUnsavedEdit}, only when it belongs to `designId`. */
export function takeUnsavedEditOf(designId: string): HeldEdit | null {
  return heldEdit?.designId === designId ? takeUnsavedEdit() : null;
}

/**
 * Resolves true once no edit is left to write, false when one could not be
 * written and the switch must not go ahead.
 *
 * The editor stays live while a write lands, so an edit made meanwhile gets
 * its own round. Only a round that finds nothing to write is settled, and a
 * failure stays reported even if a later round succeeds: the write that failed
 * may belong to a design no longer open to retry.
 */
export async function settleDesignSaves(): Promise<boolean> {
  let saved = true;
  for (let round = 0; ; round += 1) {
    flushOpenDesign();
    if (pendingWrites.size === 0) return saved;
    if (round === MAX_SETTLE_ROUNDS) return false;
    const results = await Promise.allSettled([...pendingWrites]);
    saved = saved && results.every((r) => r.status === 'fulfilled' && r.value);
  }
}

function saveDesigns(): Promise<boolean> | null {
  flushOpenDesign();
  if (pendingWrites.size > 0) return settleDesignSaves();
  return heldEdit === null ? null : Promise.resolve(false);
}

/** @internal Test isolation: each test's unmount flush would otherwise land in the next. */
export function _resetDesignSaveGate(): void {
  pendingWrites.clear();
  openDesignFlushes.clear();
  running.clear();
  forgetStoredBases();
  heldEdit = null;
}
