/**
 * IndexedDB connections that fail the way WebKit's do once its IndexedDB
 * process dies under memory pressure: every transaction on the connection
 * aborts with `UnknownError`, its pending requests fail with `AbortError`, and
 * only a new connection works again.
 *
 * Built on fake-indexeddb's own "abort a transaction" step (`_abort`), so the
 * request errors, the transaction's error and the event order are the ones the
 * IndexedDB spec gives a real browser.
 */

import { unwrap } from 'idb';
import type { IDBPDatabase } from 'idb';

interface AbortableTransaction {
  _abort(errorName: string): void;
}

type TransactionMethod = IDBDatabase['transaction'];

const brokenConnections = new WeakSet<IDBDatabase>();
const brokenNames = new Set<string>();

/** Patch `IDBDatabase.prototype.transaction`; call the returned function to undo it. */
export function installIndexedDbFaults(): () => void {
  const native = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function transaction(
    this: IDBDatabase,
    ...args: Parameters<TransactionMethod>
  ): IDBTransaction {
    const tx = native.apply(this, args);
    if (brokenConnections.has(this) || brokenNames.has(this.name)) {
      // A microtask later, the caller has queued its first requests.
      queueMicrotask(() => {
        (tx as unknown as AbortableTransaction)._abort('UnknownError');
      });
    }
    return tx;
  };
  return () => {
    IDBDatabase.prototype.transaction = native;
    brokenNames.clear();
  };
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
