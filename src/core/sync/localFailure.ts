import type { Layout } from '@/core/types';
import type { StorageError } from '@/core/result';
import { createLogger } from '@/core/logger';
import { isStorageQuotaError } from '@/core/storage/errorUtils';
import { useSyncStatusStore } from './status';
import { pullState } from './pullState';
import type { SyncAdapter, SyncKind } from './adapters/types';

const log = createLogger('SyncStore');

/** A device that can store nothing must not download every missing item on each pull. */
export const MAX_FAILURES_IN_A_ROW = 3;

/** An item that this device could not store or queue, or a kind that it could not read. */
export interface LocalFailure {
  kind: SyncKind;
  id?: string;
  error: unknown;
}

/** What a pull or a sign-in merge has not put on this device. */
export interface Gaps {
  /** The first one. */
  failure?: LocalFailure;
  /**
   * The baseplates that the account has newer than this device. Each one that
   * lands leaves the set. A layout that names one of the rest must wait: opened
   * without its baseplate, it loses the link, and that goes to the account.
   */
  readonly missingBaseplates: Set<string>;
}

export function openGaps(
  baseplates: Record<string, { readonly deletedAt?: number }> | undefined
): Gaps {
  const live = Object.entries(baseplates ?? {}).filter(([, e]) => e.deletedAt === undefined);
  return { missingBaseplates: new Set(live.map(([id]) => id)) };
}

function namedBaseplate(kind: SyncKind, payload: unknown): string | undefined {
  if (kind !== 'layouts') return undefined;
  const named = (payload as Partial<Layout> | null)?.activeBaseplateId;
  return typeof named === 'string' ? named : undefined;
}

/** The missing baseplate that a layout must wait for. */
export function awaitedBaseplate(
  kind: SyncKind,
  payload: unknown,
  gaps: { readonly missingBaseplates: ReadonlySet<string> }
): string | undefined {
  const named = namedBaseplate(kind, payload);
  return named !== undefined && gaps.missingBaseplates.has(named) ? named : undefined;
}

/**
 * Whether a copy that arrives outside a pull must wait for one. The account can
 * have got its baseplate after the last pull, so what this device holds counts too.
 */
export async function waitsForPull(
  baseplates: SyncAdapter,
  kind: SyncKind,
  payload: unknown
): Promise<boolean> {
  const named = namedBaseplate(kind, payload);
  if (named === undefined) return false;
  if (pullState.missingBaseplates.has(named)) return true;
  try {
    return !(await baseplates.list()).some((item) => item.id === named);
  } catch {
    return true;
  }
}

export function countFailure(failuresInARow: number, error: unknown): number {
  return isStorageRefusal(error) ? MAX_FAILURES_IN_A_ROW : failuresInARow + 1;
}

/** The log gets the id and the error, and the status only what a person can use. */
export function reportLocalFailure({ kind, id, error }: LocalFailure): void {
  log.warn('This device could not sync everything', { kind, id, error: String(error) });
  useSyncStatusStore.getState().reportError({ kind, isDeviceFull: isDeviceFull(error) });
}

function storageErrorOf(error: unknown): Partial<StorageError> | undefined {
  return (error instanceof Error ? error.cause : undefined) as Partial<StorageError> | undefined;
}

/** The IndexedDB stores answer "unavailable" for a full disk too, and only the cause tells. */
function isDeviceFull(error: unknown): boolean {
  // As text, which has the error's name: the message alone need not say "quota".
  return [error, storageErrorOf(error)?.cause].some((e) => isStorageQuotaError(String(e)));
}

/**
 * Whether storage itself refused, so that the next item would fail the same
 * way. The design store also answers "unavailable" for an item that made it
 * throw, and that error is then the cause.
 */
function isStorageRefusal(error: unknown): boolean {
  if (isDeviceFull(error)) return true;
  const stored = storageErrorOf(error);
  if (stored?.code !== 'STORAGE_UNAVAILABLE') return false;
  return !(stored.cause instanceof Error) || stored.cause instanceof DOMException;
}
