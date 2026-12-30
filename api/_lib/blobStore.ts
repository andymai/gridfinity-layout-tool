import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { put, head, del, list, BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import type { PutBlobResult, HeadBlobResult } from '@vercel/blob';
import { logger } from './logger.js';

/**
 * Thin, typed wrapper around `@vercel/blob` for JSON payloads.
 *
 * Centralizes content-type, access mode, and "404 returns null" semantics so
 * every endpoint doesn't reimplement them.
 *
 * Access mode: every blob is created with `access: 'public'`. Vercel Blob has
 * no per-blob ACL — security is enforced by path obscurity (unguessable
 * user-id / token segments) plus server-mediated access (clients hit
 * `/api/...` endpoints, never the raw blob URL).
 */

export interface PutJsonOptions {
  /** Whether overwriting an existing blob is permitted. Default: false. */
  allowOverwrite?: boolean;
  /** Append a random suffix to the blob path. Default: false (we use deterministic paths). */
  addRandomSuffix?: boolean;
}

/**
 * Write a JSON-serializable value to a blob path.
 * Always uses content-type `application/json` and access `public`.
 */
export async function putJson(
  path: string,
  value: unknown,
  options: PutJsonOptions = {}
): Promise<PutBlobResult> {
  return put(path, JSON.stringify(value), {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: options.addRandomSuffix ?? false,
    allowOverwrite: options.allowOverwrite ?? false,
  });
}

/**
 * The body of a blob that `head` found, or null when the blob is gone since. A
 * 404 that the CDN still holds for a blob that is there throws instead, because
 * callers take null as proof that the blob is gone.
 */
export async function fetchBlobBody(
  path: string,
  info: Pick<HeadBlobResult, 'url'>
): Promise<Response | null> {
  const response = await fetch(info.url);
  if (response.ok) return response;
  if (response.status === 404 && (await headBlob(path)) === null) return null;
  throw new Error(`Blob body fetch failed: ${response.status} ${response.statusText}`);
}

/**
 * Fetch and parse a JSON blob.
 * Returns `null` only when the blob is genuinely absent (404). Operational
 * failures — auth misconfiguration, transient outage, parse errors — propagate
 * so callers can distinguish "not there" from "couldn't reach storage."
 *
 * Path is intentionally omitted from thrown error messages because sync paths
 * embed user-identifying segments that should not appear in logs / 5xx bodies.
 */
export async function getJson<T>(path: string): Promise<T | null> {
  const info = await headBlob(path);
  if (info === null) return null;

  const response = await fetchBlobBody(path, info);
  if (response === null) return null;
  return (await response.json()) as T;
}

interface BlobRead {
  readonly info: HeadBlobResult;
  readonly response: Response;
  readonly tagMatches: boolean;
}

async function readBlob(path: string): Promise<BlobRead | null> {
  const info = await headBlob(path);
  if (info === null) return null;
  const response = await fetchBlobBody(path, info);
  if (response === null) return null;
  // The CDN marks the tag of a body that it compressed as weak, with the blob's own tag inside.
  const tag = response.headers.get('etag');
  const bodyEtag = tag?.startsWith('W/') ? tag.slice(2) : tag;
  return { info, response, tagMatches: bodyEtag === info.etag };
}

/** The JSON body that the CDN served for a blob, which can be an older one. */
export interface TaggedJson<T> {
  readonly value: T;
  /** False when the body has another tag than the current blob, or none. */
  readonly tagMatches: boolean;
  /** When the current blob was written, in ms since the epoch. */
  readonly uploadedAt: number;
}

export class DamagedJsonError extends Error {
  readonly tagMatches: boolean;
  readonly uploadedAt: number;

  constructor(tagMatches: boolean, uploadedAt: number) {
    super('Blob body is not valid JSON');
    this.name = 'DamagedJsonError';
    this.tagMatches = tagMatches;
    this.uploadedAt = uploadedAt;
  }
}

/**
 * {@link getJson}, for a caller that decides itself what to do with an older
 * body. A CDN reply with no tag never matches, so do not wait for a match
 * without a limit on the age of the blob.
 */
export async function getTaggedJson<T>(path: string): Promise<TaggedJson<T> | null> {
  const read = await readBlob(path);
  if (read === null) return null;
  const { tagMatches } = read;
  const uploadedAt = read.info.uploadedAt.getTime();
  try {
    return { value: (await read.response.json()) as T, tagMatches, uploadedAt };
  } catch (error) {
    if (error instanceof SyntaxError) throw new DamagedJsonError(tagMatches, uploadedAt);
    throw error;
  }
}

/**
 * The one of `values` that the blob holds, as {@link putJson} writes it. It reads
 * the tag only, because a read of the body leaves it in the CDN, which then
 * serves it for up to a minute after the next overwrite. The tag is the MD5 of
 * the body, but nothing documents that, so undefined can also mean that the tag
 * does not tell.
 */
export async function findHeldJson<T>(path: string, values: readonly T[]): Promise<T | undefined> {
  const tag = (await headBlob(path))?.etag;
  return values.find(
    (value) => tag === `"${createHash('md5').update(JSON.stringify(value)).digest('hex')}"`
  );
}

/** {@link findHeldJson} for one value. */
export async function holdsJson(path: string, value: object): Promise<boolean> {
  return (await findHeldJson(path, [value])) !== undefined;
}

/** A JSON blob with the tag of the blob that the body came from. */
export interface JsonVersion<T> {
  readonly value: T;
  readonly etag: string;
  /** In ms since the epoch. */
  readonly uploadedAt: number;
  readonly sizeBytes: number;
}

/**
 * {@link getJson}, for a write with {@link putJsonIfMatch}. `'stale'` when the
 * body is not the body of the current blob: the CDN serves an older body for
 * up to a minute after an overwrite, and `head` is current.
 */
export async function getJsonVersion<T>(path: string): Promise<JsonVersion<T> | 'stale' | null> {
  const read = await readBlob(path);
  if (read === null) return null;
  if (!read.tagMatches) return 'stale';
  const { info, response } = read;
  return {
    value: (await response.json()) as T,
    etag: info.etag,
    uploadedAt: info.uploadedAt.getTime(),
    sizeBytes: info.size,
  };
}

/** Overwrites the blob only while it is the one that `etag` names. False when it is not. */
export async function putJsonIfMatch(path: string, value: unknown, etag: string): Promise<boolean> {
  try {
    await put(path, JSON.stringify(value), {
      access: 'public',
      contentType: 'application/json',
      addRandomSuffix: false,
      allowOverwrite: true,
      ifMatch: etag,
    });
    return true;
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) return false;
    throw error;
  }
}

export async function deleteBlobIfMatch(path: string, etag: string): Promise<boolean> {
  try {
    await del(path, { ifMatch: etag });
    return true;
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) return false;
    // Safe to drop when the blob is gone. The SDK can report that with a plain BlobError, so the class does not tell.
    const alreadyGone = await headBlob(path).then(
      (found) => found === null,
      () => false
    );
    if (alreadyGone) return true;
    throw error;
  }
}

/**
 * Check whether a blob exists at `path` without fetching its body.
 * Returns the head metadata if found, `null` if absent (404). Other errors
 * propagate — see `getJson` for the rationale.
 */
export async function headBlob(path: string): Promise<HeadBlobResult | null> {
  try {
    return await head(path);
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
}

/**
 * Only for a `path` derived from the bytes (a content hash). A put that fails
 * because a racing writer got there first counts as success, which is safe
 * only because the path guarantees the winner stored the same bytes.
 */
export async function putContentAddressed(
  path: string,
  bytes: Uint8Array,
  contentType: string
): Promise<string> {
  const existing = await headBlob(path);
  if (existing) return existing.url;
  try {
    const result = await put(path, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
      access: 'public',
      contentType,
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    return result.url;
  } catch (error) {
    const raced = await headBlob(path);
    if (raced) return raced.url;
    throw error;
  }
}

export interface BlobUpload {
  readonly path: string;
  readonly body: Buffer;
  readonly contentType: string;
  /** Default: false. A path that a retry can compute again needs it. */
  readonly addRandomSuffix?: boolean;
  /**
   * Default: false. The blob client repeats an upload whose answer got lost, and
   * without this the store refuses the repeat. Only for a path that no other
   * request can compute, because the caller may delete the file there.
   */
  readonly allowOverwrite?: boolean;
}

/**
 * Upload every file and return the URLs in the order of `uploads`. When one
 * fails, the files that landed are deleted before the failure is thrown. The
 * delete waits for every upload to settle, because one that is still on its way
 * would land after it.
 */
export async function putAllOrNone(uploads: readonly BlobUpload[]): Promise<string[]> {
  const results = await Promise.allSettled(
    uploads.map(({ path, body, contentType, addRandomSuffix = false, allowOverwrite = false }) =>
      put(path, body, { access: 'public', contentType, addRandomSuffix, allowOverwrite })
    )
  );
  const urls = results.flatMap((result) =>
    result.status === 'fulfilled' ? [result.value.url] : []
  );
  const failed = results.find((result) => result.status === 'rejected');
  if (failed === undefined) return urls;

  // An upload can fail after its file landed, when each answer gets lost.
  const unanswered = uploads.flatMap(({ path, addRandomSuffix, allowOverwrite }, i) =>
    results[i].status === 'rejected' && allowOverwrite && !addRandomSuffix ? [path] : []
  );
  await dropUploads([...urls, ...unanswered]);
  throw failed.reason;
}

/** Deletes files that nothing refers to yet. A failure is logged, never thrown. */
export async function dropUploads(urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  await del(urls).catch((delErr: unknown) => {
    logger.error('Rollback failed: orphan blobs left after a failed upload', {
      files: urls.length,
      error: delErr instanceof Error ? delErr.message : String(delErr),
    });
  });
}

/** The URL of a blob whose path starts with `prefix`, or null when there is none. */
export async function firstBlobUrlUnder(prefix: string): Promise<string | null> {
  const { blobs } = await list({ prefix, limit: 1 });
  return blobs[0]?.url ?? null;
}

/**
 * Delete a blob at `path`.
 * Mirrors the existing share-feature behavior: errors propagate to the caller
 * (Vercel Blob does not throw on a missing blob, so this is effectively idempotent).
 */
export async function deleteBlob(path: string): Promise<void> {
  await del(path);
}

/**
 * `work`, or a throw once `deadline` passes. The SDK repeats a request that got
 * a server error for many minutes, and looks at its own abort signal only when
 * it starts the next try.
 */
export async function beforeDeadline<T>(deadline: AbortSignal, work: () => Promise<T>): Promise<T> {
  deadline.throwIfAborted();
  const { promise: aborted, reject } = Promise.withResolvers<never>();
  const onAbort = (): void => reject(deadline.reason as Error);
  deadline.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([work(), aborted]);
  } finally {
    deadline.removeEventListener('abort', onAbort);
  }
}

const DELETE_BATCH_SIZE = 100;
/** The store counts each file against its rate limit, not each request. */
const DELETE_CONCURRENCY = 4;
const DELETE_RETRY_PAUSE_MS = 1000;

/** Runs `work` for each item, for as many at a time as the store takes deletes. */
export async function fewAtOnce<T>(
  items: readonly T[],
  work: (item: T) => Promise<void>
): Promise<void> {
  // The workers share one iterator, so each takes the next item that is left.
  const queue = items.values();
  const worker = async (): Promise<void> => {
    for (const item of queue) await work(item);
  };
  await Promise.all(Array.from({ length: DELETE_CONCURRENCY }, worker));
}

async function failedBatches(batches: string[][], deadline: AbortSignal): Promise<string[][]> {
  const failed: string[][] = [];
  await fewAtOnce(batches, async (batch) => {
    try {
      await beforeDeadline(deadline, () => del(batch, { abortSignal: deadline }));
    } catch (error) {
      logger.warn('Blob delete failed', {
        files: batch.length,
        error: error instanceof Error ? error.message : String(error),
      });
      failed.push(batch);
    }
  });
  return failed;
}

/**
 * Deletes files by path or URL, and gives back the ones that may still be
 * there. A batch that fails gets one more try, after a pause: the SDK repeats a
 * server error by itself, but not a refusal for the rate limit. The store can
 * delete a part of a batch before it fails, so its whole list comes back.
 */
export async function deleteBlobs(
  targets: readonly string[],
  deadline: AbortSignal
): Promise<string[]> {
  const batches: string[][] = [];
  for (let start = 0; start < targets.length; start += DELETE_BATCH_SIZE) {
    batches.push(targets.slice(start, start + DELETE_BATCH_SIZE));
  }
  const failed = await failedBatches(batches, deadline);
  if (failed.length === 0) return [];
  await wait(DELETE_RETRY_PAUSE_MS, undefined, { signal: deadline }).catch(() => undefined);
  return (await failedBatches(failed, deadline)).flat();
}

/** The path of every blob whose path starts with `prefix`. */
export async function listBlobPaths(prefix: string, deadline: AbortSignal): Promise<string[]> {
  const paths: string[] = [];
  let cursor: string | undefined;
  do {
    const from = cursor;
    const page = await beforeDeadline(deadline, () =>
      list({ prefix, cursor: from, abortSignal: deadline })
    );
    paths.push(...page.blobs.map((blob) => blob.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor !== undefined);
  return paths;
}
