/**
 * IndexedDB connections that fail the way WebKit's do once its IndexedDB
 * process dies under memory pressure: every transaction on the connection
 * aborts with `UnknownError`, its pending requests fail with `AbortError`, and
 * only a new connection works again.
 *
 * Built on fake-indexeddb's own "abort a transaction" step (`_abort`), so the
 * request errors, the transaction's error and the event order are the ones the
 * IndexedDB spec gives a real browser.
 *
 * It also fails an open the way WebKit can: the version change aborts before
 * its `upgradeneeded` event runs, and the event then fires with the request's
 * result cleared.
 */

import { unwrap } from 'idb';
import type { IDBPDatabase } from 'idb';

interface AbortableTransaction {
  _abort(errorName: string): void;
}

type TransactionMethod = IDBDatabase['transaction'];

const brokenConnections = new WeakSet<IDBDatabase>();
const brokenNames = new Set<string>();
/** For each database name, what runs when its next transaction fails. */
const nextFailures = new Map<string, Array<() => void>>();
/** For each database name, whether its next upgrade also aborts the version change. */
const clearedUpgrades = new Map<string, boolean>();
/** For each database name, the write whose answer gets lost. */
const lostCommits = new Map<string, { storeName: string; onLost: () => void }>();

/**
 * Patch `IDBDatabase.prototype.transaction` and `IDBFactory.prototype.open`;
 * call the returned function to undo it.
 */
export function installIndexedDbFaults(): () => void {
  const native = IDBDatabase.prototype.transaction;
  const nativeOpen = IDBFactory.prototype.open;
  IDBDatabase.prototype.transaction = function transaction(
    this: IDBDatabase,
    ...args: Parameters<TransactionMethod>
  ): IDBTransaction {
    const tx = native.apply(this, args);
    const onFailure = nextFailures.get(this.name)?.shift();
    if (onFailure || brokenConnections.has(this) || brokenNames.has(this.name)) {
      // A microtask later, the caller has queued its first requests.
      queueMicrotask(() => {
        (tx as unknown as AbortableTransaction)._abort('UnknownError');
        onFailure?.();
      });
      return tx;
    }
    const lostCommit = lostCommits.get(this.name);
    if (
      lostCommit &&
      tx.mode === 'readwrite' &&
      tx.objectStoreNames.contains(lostCommit.storeName)
    ) {
      lostCommits.delete(this.name);
      // Added before the caller's own listener, so it runs first.
      tx.addEventListener('complete', (event) => {
        event.stopImmediatePropagation();
        (tx as { error: DOMException | null }).error = new DOMException(undefined, 'UnknownError');
        lostCommit.onLost();
        // fake-indexeddb dispatches only events of its own class.
        const FakeEvent = event.constructor as typeof Event;
        tx.dispatchEvent(new FakeEvent('abort'));
      });
    }
    return tx;
  };
  IDBFactory.prototype.open = function open(
    this: IDBFactory,
    ...args: Parameters<IDBFactory['open']>
  ): IDBOpenDBRequest {
    const request = nativeOpen.apply(this, args);
    const abortVersionChange = clearedUpgrades.get(args[0]);
    if (abortVersionChange !== undefined) {
      clearedUpgrades.delete(args[0]);
      // Added before the caller's own listener, so it runs first.
      request.addEventListener('upgradeneeded', () => {
        if (abortVersionChange) request.transaction?.abort();
        (request as unknown as { result: unknown }).result = undefined;
      });
    }
    return request;
  };
  return () => {
    IDBDatabase.prototype.transaction = native;
    IDBFactory.prototype.open = nativeOpen;
    brokenNames.clear();
    nextFailures.clear();
    clearedUpgrades.clear();
    lostCommits.clear();
  };
}

/**
 * Make the next open of `name` reach its `upgradeneeded` listeners as WebKit
 * can after the version change aborts: `request.result` reads `undefined`, and
 * the open fails with `AbortError` next. With `abortVersionChange: false`, only
 * the result reads `undefined`, and the version change is still live.
 */
export function clearNextUpgradeResult(
  name: string,
  { abortVersionChange = true }: { abortVersionChange?: boolean } = {}
): void {
  clearedUpgrades.set(name, abortVersionChange);
}

/**
 * Fail only the next transaction on any connection to `name`, then call
 * `onFailure`, for example to write as another page would before a retry.
 */
export function failNextTransaction(name: string, onFailure: () => void = () => undefined): void {
  nextFailures.set(name, [...(nextFailures.get(name) ?? []), onFailure]);
}

/**
 * Let the next write to `storeName` commit, but report it as failed, as when the
 * connection is lost before the page hears of the commit. `onLost` runs in between.
 */
export function loseNextCommit(
  name: string,
  storeName: string,
  onLost: () => void = () => undefined
): void {
  lostCommits.set(name, { storeName, onLost });
}

/** Fail every later transaction on the browser connection behind `db`. */
export function breakConnection(db: IDBPDatabase, storeName: string): void {
  const tx = db.transaction(storeName, 'readonly');
  brokenConnections.add(unwrap(tx).db);
}

/**
 * Close the browser connection behind `db` with no `close` event, as a browser
 * can: the owner still holds it, and its next `transaction()` throws
 * `InvalidStateError`.
 */
export function closeConnectionSilently(db: IDBPDatabase, storeName: string): void {
  const tx = db.transaction(storeName, 'readonly');
  unwrap(tx).db.close();
}

/** Fail every transaction on every connection to `name`, new ones included. */
export function breakDatabase(name: string): void {
  brokenNames.add(name);
}
