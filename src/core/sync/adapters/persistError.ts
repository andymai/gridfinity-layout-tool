import { isOk } from '@/core/result';
import type { Result, StorageError } from '@/core/result';

/**
 * Build the Error a sync adapter throws when a local persist fails while
 * applying a remote change. The engine surfaces the throw through
 * `reportUncaught`, which reads `error.message`, and exception autocapture
 * walks `Error.cause` — so folding the `StorageError.code` into the message
 * and attaching the error as `cause` names *why* the write failed (quota,
 * unavailable, corrupted) instead of a bare "saveDesign failed for X" that
 * no telemetry can act on.
 */
export function syncPersistError(operation: string, id: string, error: StorageError): Error {
  return new Error(`${operation} failed for ${id}: ${error.code}`, { cause: error });
}

/**
 * The row of a read for a push, or null for one that is gone or damaged, which
 * has nothing to send. Storage that gives no answer throws instead, because the
 * engine drops the queued edit of a null.
 */
export function readableOrNull<T>(
  operation: string,
  id: string,
  read: Result<T, StorageError>
): T | null {
  if (isOk(read)) return read.value;
  if (read.error.code === 'STORAGE_UNAVAILABLE') throw syncPersistError(operation, id, read.error);
  return null;
}
