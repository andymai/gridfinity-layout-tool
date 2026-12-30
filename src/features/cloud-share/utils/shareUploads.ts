/**
 * Uploads from this tab to each share, one at a time. Both uploaders (a
 * collab room's and the owner's local one) go through here, and so does a
 * room that the owner left or opened again. A request that comes while an
 * upload runs waits, and a later request replaces it, so an older layout
 * never lands after a newer one from this tab.
 */

import { isOk, isRetryable, type ApiError, type Result, type StorageError } from '@/core/result';

/** The link's answer to a save that it took. */
export interface SavedUpload {
  readonly lastUpdatedAt?: string;
}

export type UploadError = ApiError | StorageError;

/** The save that the link took, or the error that it gave instead. */
export type UploadAnswer = Result<SavedUpload, UploadError>;

export interface ShareUpload {
  /** The layout that the upload saves. Equal keys save equal layouts. */
  readonly key: string;
  readonly send: () => Promise<UploadAnswer>;
  /** Records a save of this layout, whichever request sent it. */
  readonly record: (saved: SavedUpload) => void;
  readonly content: () => string;
  readonly refusalStands: () => boolean | Promise<boolean>;
  readonly refused: (error: UploadError) => void;
  /**
   * False once a newer layout replaces this one, by any path (a local edit, a
   * remote one, the owner leaving the room). A retry sends only a current layout.
   */
  readonly current: () => boolean | Promise<boolean>;
  readonly replacement?: () => Promise<ShareUpload | null>;
}

/**
 * Waits before each new try of an upload that failed with a retryable error.
 * Both uploaders save only after an edit, so without a retry the link keeps
 * the older layout until the next edit.
 */
export const UPLOAD_RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000] as const;

interface ShareQueue {
  waiting: ShareUpload | null;
}

const queues = new Map<string, ShareQueue>();
const retries = new Map<string, ReturnType<typeof setTimeout>>();
/** Moves on with each request, so a retry that awaits `current()` can see it lost. */
const epochs = new Map<string, number>();
const toldRefusals = new Map<string, string>();

function supersedeRetry(shareId: string): void {
  const timer = retries.get(shareId);
  if (timer !== undefined) clearTimeout(timer);
  retries.delete(shareId);
  epochs.set(shareId, (epochs.get(shareId) ?? 0) + 1);
}

function scheduleRetry(shareId: string, upload: ShareUpload, attempt: number): void {
  const epoch = epochs.get(shareId);
  retries.set(
    shareId,
    setTimeout(() => {
      retries.delete(shareId);
      void Promise.resolve()
        .then(upload.current)
        .catch(() => false)
        .then((current) => {
          if (current && epochs.get(shareId) === epoch) start(shareId, upload, attempt + 1);
        });
    }, UPLOAD_RETRY_DELAYS_MS[attempt])
  );
}

async function tellRefusal(
  shareId: string,
  upload: ShareUpload,
  error: UploadError
): Promise<void> {
  const epoch = epochs.get(shareId);
  if (!(await upload.refusalStands())) {
    const replacement = await upload.replacement?.().catch(() => {
      // Without a readable copy there is nothing newer to send.
      return null;
    });
    if (replacement && epochs.get(shareId) === epoch) start(shareId, replacement);
    return;
  }
  if (epochs.get(shareId) !== epoch) return;
  const content = upload.content();
  if (toldRefusals.get(shareId) === content) return;
  toldRefusals.set(shareId, content);
  upload.refused(error);
}

export function forgetReplacedRefusal(
  shareId: string,
  { content }: Pick<ShareUpload, 'content'>
): void {
  const told = toldRefusals.get(shareId);
  if (told !== undefined && told !== content()) toldRefusals.delete(shareId);
}

function start(shareId: string, upload: ShareUpload, attempt = 0): void {
  supersedeRetry(shareId);
  const queue: ShareQueue = { waiting: null };
  queues.set(shareId, queue);
  void upload
    .send()
    .catch((): null => null)
    .then((answer) => {
      if (queues.get(shareId) !== queue) return;
      queues.delete(shareId);
      const saved = answer && isOk(answer) ? answer.value : null;
      if (saved) {
        toldRefusals.delete(shareId);
        upload.record(saved);
      }
      const next = queue.waiting;
      if (next) {
        // The request that sent this layout can be gone (a room that the
        // owner left), so the one that waits for it records the save.
        if (saved && next.key === upload.key) next.record(saved);
        else start(shareId, next);
        return;
      }
      if (!answer || isOk(answer)) return;
      if (!isRetryable(answer.error.code)) void tellRefusal(shareId, upload, answer.error);
      else if (attempt < UPLOAD_RETRY_DELAYS_MS.length) scheduleRetry(shareId, upload, attempt);
    });
}

/** Send `upload` now, or after the upload in flight to the same share. */
export function queueShareUpload(shareId: string, upload: ShareUpload): void {
  const queue = queues.get(shareId);
  if (queue) queue.waiting = upload;
  else start(shareId, upload);
}

/**
 * The link holds `upload`'s layout. Nothing that waits is newer, so drop it.
 * But the upload in flight can replace that layout on the link, so `upload`
 * waits for it, and runs if the link took another layout.
 */
export function keepShareLayout(shareId: string, upload: ShareUpload): void {
  supersedeRetry(shareId);
  toldRefusals.delete(shareId);
  const queue = queues.get(shareId);
  if (queue) queue.waiting = upload;
}

/** Drop what waits for the share: a newer layout replaces it. */
export function dropWaitingUpload(shareId: string): void {
  supersedeRetry(shareId);
  const queue = queues.get(shareId);
  if (queue) queue.waiting = null;
}

export function __resetShareUploadsForTests(): void {
  queues.clear();
  for (const timer of retries.values()) clearTimeout(timer);
  retries.clear();
  epochs.clear();
  toldRefusals.clear();
}
