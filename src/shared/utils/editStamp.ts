/**
 * The `modifiedAt` for an edit of a copy stamped `previous`: the time now, or
 * 1 ms after `previous` when that is later. Sync keeps the copy with the later
 * stamp, and a device whose clock runs fast can stamp a copy ahead of this
 * clock. An edit must still sort after the copy it changes.
 */
export function stampAfter(previous: number | undefined, now: number = Date.now()): number {
  return previous !== undefined && Number.isFinite(previous) ? Math.max(now, previous + 1) : now;
}

/** {@link stampAfter} for a stamp stored as an ISO string. */
export function isoStampAfter(previous: string | undefined, now: number = Date.now()): string {
  return new Date(
    stampAfter(previous === undefined ? undefined : Date.parse(previous), now)
  ).toISOString();
}

/**
 * The `modifiedAt` for a deleted item, last stamped `previous`, that comes back.
 * Its delete has the time {@link stampAfter} gave, possibly in this same ms, and
 * the server lets the delete win a tie.
 */
export function stampForRestore(previous: number | undefined, now: number = Date.now()): number {
  return stampAfter(previous, now) + 1;
}

export const OLDER_THAN_ANY_ACCOUNT_COPY = 1;
const OLDEST_ACCOUNT_COPY = OLDER_THAN_ANY_ACCOUNT_COPY + 1;

export function isFoundStamp(modifiedAt: number): boolean {
  return modifiedAt <= OLDEST_ACCOUNT_COPY;
}

export function stampForAccount(modifiedAt: number): number {
  return Math.max(modifiedAt, OLDEST_ACCOUNT_COPY);
}

interface Stamped {
  readonly createdAt: number;
  readonly modifiedAt: number;
}

export function shownEditTime({ createdAt, modifiedAt }: Stamped): number {
  return isFoundStamp(modifiedAt) ? createdAt : modifiedAt;
}
