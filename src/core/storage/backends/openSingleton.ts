/**
 * One open-and-cache singleton behind every IndexedDB database in the app.
 *
 * An accessor opens its database on first use and hands the same connection to
 * every later caller. Every caller gets these properties:
 *
 * - Concurrent `get()` calls share one in-flight open, so a burst of
 *   fire-and-forget writes cannot open several connections to the same name.
 * - A browser-initiated `close` (mobile tab eviction, a version change from
 *   another tab) drops the cached handle, so the next `get()` reopens instead
 *   of handing out a dead connection.
 * - A failed open rejects. Callers that treat "no database" as a cache miss
 *   pass `onUnavailable` to degrade to `null` instead.
 * - A lost connection is replaced. WebKit fails every transaction on a
 *   connection with `UnknownError` once its IndexedDB process dies (memory
 *   pressure on iOS), until the page opens a new one. A shorthand call
 *   (`db.get`, `db.put`, ...) or a `run()` operation that fails that way runs
 *   once more on a new connection, and the outcome is reported once. Not after
 *   a data clear has begun in this tab: it then fails.
 * - On a page whose data was cleared, or is being cleared by another tab, no
 *   call settles any more and no transaction starts: its late writes would
 *   bring the data back, and an error would only show in a page that is going
 *   away.
 * - No transaction's `done` promise becomes an unhandled rejection. idb makes
 *   one for every transaction whether or not anyone awaits it.
 */

import { openDB } from 'idb';
import type { IDBPDatabase, IDBPTransaction, OpenDBCallbacks } from 'idb';
import { isDatabaseMissing, MissingDatabaseError } from '@/shared/utils/missingDatabase';
import { clearsBegunHere, isPageLeaving } from '../dataCleared';
import { isStorageQuotaError } from '../errorUtils';

type UpgradeCallback = NonNullable<OpenDBCallbacks<unknown>['upgrade']>;
type AnyTransaction = IDBPTransaction<unknown, ArrayLike<string>, IDBTransactionMode>;
type StoreTransaction<Mode extends IDBTransactionMode> = IDBPTransaction<unknown, [string], Mode>;
type AnyFunction = (...args: unknown[]) => unknown;
type Shorthand = (...args: unknown[]) => Promise<unknown>;

export interface DbAccessorOptions {
  readonly name: string;
  readonly version: number;
  readonly upgrade: UpgradeCallback;
  /**
   * Resolve `null` instead of rejecting when the database cannot be opened
   * (private mode, disabled storage, a version the browser refuses). The
   * failure sticks: later `get()` calls resolve `null` without retrying.
   */
  readonly onUnavailable?: (error: unknown) => null;
  /**
   * Close the connection when another connection asks to delete or upgrade
   * the database, so an open connection never blocks that request. The next
   * `get()` opens a new connection.
   */
  readonly closeOnVersionChange?: boolean;
}

export interface DbAccessor<TDb extends IDBPDatabase | null = IDBPDatabase> {
  get(): Promise<TDb>;
  /**
   * Run `operation`, and run it once more on a new connection when the
   * connection is lost during it. The operation must make its own
   * transactions and keep side effects outside IndexedDB until they commit,
   * because a second run starts from the beginning.
   */
  run<T>(operation: (db: TDb) => Promise<T>): Promise<T>;
  transaction<Mode extends IDBTransactionMode>(
    storeName: string,
    mode: Mode
  ): Promise<StoreTransaction<Mode> | Extract<TDb, null>>;
  /** Forget `db` if it is the cached connection, and close it. */
  invalidate(db: IDBPDatabase): void;
  /** Close and forget the cached connection; the next `get()` opens fresh. */
  close(): void;
}

const READ_SHORTHANDS = ['get', 'getKey', 'getAll', 'getAllKeys', 'count'];
const WRITE_SHORTHANDS = ['put', 'add', 'delete', 'clear'];
/** idb's one-transaction methods on the database object. */
const SHORTHANDS: ReadonlySet<PropertyKey> = new Set([
  ...READ_SHORTHANDS,
  ...READ_SHORTHANDS.map((method) => `${method}FromIndex`),
  ...WRITE_SHORTHANDS,
]);

const LOST_CONNECTION_ERRORS: ReadonlySet<string> = new Set([
  'UnknownError',
  'InvalidStateError',
  'TransactionInactiveError',
]);
const LOST_CONNECTION_MESSAGES = [
  'in-progress transaction',
  'connection is closing',
  'transaction is not active',
  'transaction has finished',
];

function errorName(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { name } = error as { name?: unknown };
  return typeof name === 'string' ? name : null;
}

/**
 * True when an error means the connection it came from cannot be trusted and
 * a new one can recover. A full disk also surfaces as `UnknownError` on
 * Chromium; it stays with the caller, because a new connection cannot fix it.
 */
function isLostConnectionError(error: unknown): boolean {
  const name = errorName(error);
  if (name === null || isStorageQuotaError(error)) return false;
  if (LOST_CONNECTION_ERRORS.has(name)) return true;
  const { message } = error as { message?: unknown };
  if (typeof message !== 'string') return false;
  const lower = message.toLowerCase();
  return LOST_CONNECTION_MESSAGES.some((pattern) => lower.includes(pattern));
}

/**
 * The lost-connection error behind `error`, or null. A transaction that aborts
 * fails its pending requests with `AbortError` and keeps the cause as its own
 * error, so an `AbortError` is judged by the transactions the attempt made.
 */
async function lostConnectionCause(
  error: unknown,
  transactions: readonly AnyTransaction[]
): Promise<unknown> {
  if (isLostConnectionError(error)) return error;
  if (errorName(error) !== 'AbortError') return null;
  for (const tx of transactions) {
    const txError = await tx.done.then(
      () => null,
      (reason: unknown) => reason
    );
    if (isLostConnectionError(txError)) return txError;
  }
  return null;
}

function closedConnectionCause(error: unknown): unknown {
  return errorName(error) === 'InvalidStateError' ? error : null;
}

interface ErrorModule {
  captureException: (error: Error, context?: Record<string, unknown>) => void;
}
let loadingErrorModule: Promise<ErrorModule> | null = null;

/**
 * Loaded on demand: the error module pulls the layout store into its graph,
 * which storage must not depend on statically. One in-flight import is shared.
 */
function loadErrorModule(): Promise<ErrorModule> {
  loadingErrorModule ??= import('@/shared/analytics/posthog/eventsErrors').catch(
    (error: unknown) => {
      loadingErrorModule = null;
      throw error;
    }
  );
  return loadingErrorModule;
}

/** `none` is a transaction that its caller made, which does not try again. */
type RetryOutcome = 'recovered' | 'failed' | 'none';

/**
 * Connections whose loss is already reported: a burst of failures on one is
 * one failure. Caller-made transactions keep their own record, so their
 * report cannot hide the outcome of an operation that tries again.
 */
const reportedRetries = new WeakSet<IDBPDatabase>();
const reportedStandalone = new WeakSet<IDBPDatabase>();

const reportedErrors = new WeakSet<object>();

export function markStorageErrorReported(error: unknown): void {
  if (typeof error === 'object' && error !== null) reportedErrors.add(error);
}

export const isReportedStorageError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && reportedErrors.has(error);

function reportLostConnection(
  database: string,
  lost: IDBPDatabase,
  cause: unknown,
  outcome: RetryOutcome
): void {
  markStorageErrorReported(cause);
  const reported = outcome === 'none' ? reportedStandalone : reportedRetries;
  if (reported.has(lost)) return;
  reported.add(lost);
  // A DOMException goes through as it is: posthog-js records its name with it.
  const error = errorName(cause) === null ? new Error(String(cause)) : (cause as Error);
  void loadErrorModule()
    .then((module) =>
      module.captureException(error, {
        source: 'indexeddb',
        idb_database: database,
        idb_retry: outcome,
      })
    )
    .catch(() => undefined);
}

/**
 * Stands in for a transaction on a page that may not write any more. It takes
 * every call and every property, and an `await` on any of them never ends.
 */
const NEVER_SETTLES: unknown = new Proxy(() => undefined, {
  get: (_target, prop) => (prop === 'then' ? () => undefined : NEVER_SETTLES),
  apply: () => NEVER_SETTLES,
});

export function createDbAccessor(
  options: DbAccessorOptions & { readonly onUnavailable: (error: unknown) => null }
): DbAccessor<IDBPDatabase | null>;
export function createDbAccessor(options: DbAccessorOptions): DbAccessor;
export function createDbAccessor(options: DbAccessorOptions): DbAccessor<IDBPDatabase | null> {
  const { name, version, upgrade, onUnavailable, closeOnVersionChange } = options;

  let instance: IDBPDatabase | null = null;
  let pending: Promise<IDBPDatabase | null> | null = null;
  let unavailable = false;
  // Bumped by close(): an open still in flight when it lands must not write
  // its result back into the state the caller just cleared.
  let generation = 0;

  /** The view `get()` hands out for each connection, and the connection behind each view. */
  const views = new WeakMap<IDBPDatabase, IDBPDatabase>();
  const connections = new WeakMap<IDBPDatabase, IDBPDatabase>();

  async function open(): Promise<IDBPDatabase | null> {
    const openedAt = generation;
    let db: IDBPDatabase;
    try {
      if (isDatabaseMissing()) throw new MissingDatabaseError();
      db = await openDB(name, version, {
        upgrade(database: IDBPDatabase | undefined, oldVersion, newVersion, transaction, event) {
          transaction.done.catch(() => undefined);
          // WebKit can run this after the version change aborts, with the
          // request's result cleared to undefined. The open rejects with
          // AbortError next; the abort makes sure that nothing commits.
          if (!database) {
            try {
              transaction.abort();
            } catch {
              // Already aborted.
            }
            return;
          }
          upgrade(database, oldVersion, newVersion, transaction, event);
        },
      });
    } catch (error: unknown) {
      if (isPageLeaving()) return new Promise(() => undefined);
      if (!onUnavailable) throw error;
      if (openedAt === generation) unavailable = true;
      return onUnavailable(error);
    }

    db.addEventListener('close', () => {
      if (instance === db) instance = null;
    });
    if (closeOnVersionChange) db.addEventListener('versionchange', () => invalidate(db));
    if (openedAt === generation) instance = db;
    return db;
  }

  function getConnection(): Promise<IDBPDatabase | null> {
    if (isPageLeaving()) return new Promise(() => undefined);
    if (instance) return Promise.resolve(instance);
    if (unavailable) return Promise.resolve(null);
    if (pending) return pending;

    const inFlight: Promise<IDBPDatabase | null> = open().finally(() => {
      if (pending === inFlight) pending = null;
    });
    pending = inFlight;
    return inFlight;
  }

  /** Connections this accessor closed, whose `InvalidStateError` is no loss. */
  const closedHere = new WeakSet<IDBPDatabase>();

  function invalidate(db: IDBPDatabase): void {
    const connection = connections.get(db) ?? db;
    if (instance === connection) instance = null;
    closedHere.add(connection);
    try {
      connection.close();
    } catch {
      // Connection was already closing.
    }
  }

  function noteLost(connection: IDBPDatabase, cause: unknown, standalone: boolean): void {
    const ownClose = closedHere.has(connection);
    invalidate(connection);
    if (standalone && !ownClose) reportLostConnection(name, connection, cause, 'none');
  }

  /**
   * The abort event, not `done`: a failed request rejects `done` before the
   * transaction has its error. A caller-made transaction never reaches
   * {@link runOn}, so its loss is reported here.
   */
  function watch(connection: IDBPDatabase, tx: AnyTransaction, standalone: boolean): void {
    const markLoss = (cause: unknown, error: unknown): void => {
      if (!standalone || !isLostConnectionError(cause)) return;
      if (!closedHere.has(connection) || reportedStandalone.has(connection)) {
        markStorageErrorReported(error);
      }
    };
    tx.done.catch((error: unknown) => markLoss(error, error));
    const markRequest = ({ target }: Event): void => {
      const { error } = target as IDBRequest;
      markLoss(tx.error ?? error, error);
    };
    tx.addEventListener('error', markRequest, { capture: true });
    tx.addEventListener('abort', () => {
      if (isLostConnectionError(tx.error)) noteLost(connection, tx.error, standalone);
    });
  }

  /**
   * `connection` with every transaction it makes watched. An attempt's view
   * also records them in `transactions` and runs shorthands as idb wrote them,
   * with the view as their receiver, so each one's transaction is watched and
   * recorded too. The view `get()` hands out runs shorthands through
   * {@link runOn} instead.
   */
  function viewOf(connection: IDBPDatabase, transactions: AnyTransaction[] | null): IDBPDatabase {
    return new Proxy(connection, {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, target);
        if (typeof value !== 'function') return value;
        const method = value as AnyFunction;
        if (prop === 'transaction') {
          return (...args: unknown[]) => {
            if (isPageLeaving()) return NEVER_SETTLES;
            let tx: AnyTransaction;
            try {
              tx = method.apply(target, args) as AnyTransaction;
            } catch (error: unknown) {
              if (isLostConnectionError(error)) noteLost(connection, error, !transactions);
              throw error;
            }
            transactions?.push(tx);
            watch(connection, tx, !transactions);
            return tx;
          };
        }
        if (!SHORTHANDS.has(prop)) {
          // idb's wrapped native methods need its own proxy as `this`.
          return (...args: unknown[]) => method.apply(target, args);
        }
        if (transactions) return (...args: unknown[]) => method.apply(receiver, args);
        return (...args: unknown[]) =>
          runOn(connection, (on) =>
            attempt(on, (db) => (Reflect.get(db, prop) as Shorthand)(...args))
          );
      },
    });
  }

  /** The view `get()` hands out for `connection`; one per connection, so callers can compare. */
  function sharedViewOf(connection: IDBPDatabase): IDBPDatabase {
    const existing = views.get(connection);
    if (existing) return existing;
    const view = viewOf(connection, null);
    views.set(connection, view);
    connections.set(view, connection);
    return view;
  }

  async function attempt<T>(
    connection: IDBPDatabase,
    operation: (db: IDBPDatabase) => Promise<T>,
    causeOf: (
      error: unknown,
      transactions: readonly AnyTransaction[]
    ) => unknown = lostConnectionCause
  ): Promise<T> {
    const transactions: AnyTransaction[] = [];
    try {
      const result = await operation(viewOf(connection, transactions));
      // A caller can note a result in localStorage, which the clear has emptied.
      return isPageLeaving() ? await new Promise<T>(() => undefined) : result;
    } catch (error: unknown) {
      // A caller can answer a failure by saving somewhere else.
      if (isPageLeaving()) return new Promise(() => undefined);
      const cause = await causeOf(error, transactions);
      throw cause === null ? error : new LostConnection(connection, cause);
    }
  }

  async function runOn<T>(
    connection: IDBPDatabase,
    tryOn: (on: IDBPDatabase) => Promise<T>
  ): Promise<T> {
    if (isPageLeaving()) return new Promise(() => undefined);
    const clearsBefore = clearsBegunHere();
    const isOvertaken = (): boolean => clearsBegunHere() !== clearsBefore;
    try {
      return await tryOn(connection);
    } catch (first: unknown) {
      if (!(first instanceof LostConnection)) throw first;
      invalidate(connection);
      try {
        // Run again, it could put back what a clear has removed since. It must
        // not wait for the end of the clear, which can be waiting for it.
        if (isOvertaken()) throw first.cause;
        const fresh = await getConnection();
        if (!fresh || isOvertaken()) throw first.cause;
        const result = await tryOn(fresh);
        reportLostConnection(name, connection, first.cause, 'recovered');
        return result;
      } catch (second: unknown) {
        reportLostConnection(name, connection, first.cause, 'failed');
        if (!(second instanceof LostConnection)) throw second;
        invalidate(second.connection);
        // Its loss is part of this failure, already reported.
        reportedRetries.add(second.connection);
        const isSameFailure = String(second.cause) === String(first.cause);
        if (isSameFailure) markStorageErrorReported(second.cause);
        throw second.cause;
      }
    }
  }

  function get(): Promise<IDBPDatabase | null> {
    return getConnection().then((connection) => connection && sharedViewOf(connection));
  }

  async function run<T>(operation: (db: IDBPDatabase | null) => Promise<T>): Promise<T> {
    const connection = await getConnection();
    if (!connection) return isPageLeaving() ? new Promise(() => undefined) : operation(null);
    return runOn(connection, (on) => attempt(on, operation));
  }

  function startOn<Mode extends IDBTransactionMode>(
    connection: IDBPDatabase,
    storeName: string,
    mode: Mode
  ): StoreTransaction<Mode> {
    if (isPageLeaving()) return NEVER_SETTLES as StoreTransaction<Mode>;
    let tx: StoreTransaction<Mode>;
    try {
      tx = connection.transaction(storeName, mode);
    } catch (error: unknown) {
      const isClosed = errorName(error) === 'InvalidStateError';
      if (!isClosed && isLostConnectionError(error)) noteLost(connection, error, true);
      throw error;
    }
    watch(connection, tx as unknown as AnyTransaction, true);
    return tx;
  }

  async function transaction<Mode extends IDBTransactionMode>(
    storeName: string,
    mode: Mode
  ): Promise<StoreTransaction<Mode> | null> {
    const db = await get();
    if (!db) return null;
    return runOn(connections.get(db) ?? db, (on) =>
      attempt(
        on,
        () =>
          new Promise<StoreTransaction<Mode>>((resolve) => {
            resolve(startOn(on, storeName, mode));
          }),
        closedConnectionCause
      )
    );
  }

  function close(): void {
    generation += 1;
    pending = null;
    unavailable = false;
    const db = instance;
    instance = null;
    if (db) closedHere.add(db);
    db?.close();
  }

  return { get, run, transaction, invalidate, close };
}

/** An attempt's failure, carrying the connection it lost and the error that lost it. */
class LostConnection {
  readonly connection: IDBPDatabase;
  readonly cause: unknown;

  constructor(connection: IDBPDatabase, cause: unknown) {
    this.connection = connection;
    this.cause = cause;
  }
}
