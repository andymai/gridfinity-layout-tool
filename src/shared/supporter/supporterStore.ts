import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { useSessionStore } from '@/core/sync/session/useSession';
import { usePassed } from '@/shared/hooks/usePassed';
import { ALLOWANCE_PARTS } from './allowanceParts';

/** What an endpoint counts in the allowance of a Supporter. */
export type AllowanceUnit = 'traces' | 'questions';

/** What the allowance still pays for, from the server's notice on. */
export interface AllowanceLeft {
  /** About how many more. */
  readonly left: number;
  /** When it pays for one more, in epoch ms. Null: not before the time ends, or the server told it for the other unit only. */
  readonly moreAt: number | null;
}

export interface FreeTracesLeft {
  readonly left: number;
  readonly backAt: number | null;
}

interface SupporterState {
  /** The server counts what a maker uses in free traces and Supporter time, and not in credits. */
  readonly counts: boolean;
  /** This asker can buy Supporter time now. */
  readonly sold: boolean;
  /** The end of this account's time, in epoch ms. Null: it has none. */
  readonly until: number | null;
  /** A monthly payment gives the time, and the next one moves `until`. */
  readonly member: boolean;
  /** No time runs, and `until` is only a time ahead: the allowance of a gift makes the Supporter. */
  readonly noEnd: boolean;
  /** The end of the bought days, in epoch ms: a payment for days moves it, and not always `until`. Null: none run. */
  readonly boughtUntil: number | null;
  /** When a Ko-fi gift that the app thanks for last landed, in epoch ms. A renewal of a running membership does not move it. */
  readonly kofiAt: number | null;
  /** Null: nothing to tell, because most of the allowance is there. */
  readonly traces: AllowanceLeft | null;
  readonly questions: AllowanceLeft | null;
  /** Null: the server did not count them. */
  readonly freeTraces: FreeTracesLeft | null;
}

const NOTHING_KNOWN = {
  until: null,
  member: false,
  noEnd: false,
  boughtUntil: null,
  kofiAt: null,
  traces: null,
  questions: null,
  freeTraces: null,
};

const NO_SERVER = { counts: false, sold: false, ...NOTHING_KNOWN };

/** This account as a Supporter, as the last answers of the server told it. */
export const useSupporter = create<SupporterState>(() => NO_SERVER);

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

function timeOf(value: unknown): number | null {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
}

function allowanceOf(value: unknown): AllowanceLeft | null {
  const { left, moreAt } = record(value);
  return typeof left === 'number' ? { left, moreAt: timeOf(moreAt) } : null;
}

const OTHER = { traces: 'questions', questions: 'traces' } as const;

/**
 * A notice in `unit`, for the other unit. It names no more than the allowance
 * pays for, and a refill only when that one brings one more of the other unit.
 */
function inOtherUnit(low: AllowanceLeft, unit: AllowanceUnit): AllowanceLeft {
  const of = (uses: number): number =>
    Math.floor((uses * ALLOWANCE_PARTS[unit]) / ALLOWANCE_PARTS[OTHER[unit]]);
  const left = of(low.left);
  return { left, moreAt: of(low.left + 1) > left ? low.moreAt : null };
}

/**
 * When the browser asked for the answer that the store holds of the time and of
 * the sale, in epoch ms. The time of asking orders two answers, because the one
 * that arrives last can be the older one.
 */
const askedAt = { time: 0, sale: 0 };

type Time = Pick<SupporterState, 'until' | 'member' | 'noEnd' | 'boughtUntil' | 'kofiAt'>;

/** What a response says of the time of a Supporter. Null: a shape that tells nothing. */
export function supporterTimeOf(supporter: unknown): Time | null {
  const { until: ends, member, noEnd, boughtUntil, kofiAt } = record(supporter);
  const until = timeOf(ends);
  if (until === null && supporter !== null) return null;
  // With no end of their own named, bought days give `until` unless a membership or a gift does.
  const bought = timeOf(boughtUntil) ?? (member === true || noEnd === true ? null : until);
  return {
    until,
    member: member === true,
    noEnd: noEnd === true,
    boughtUntil: bought,
    kofiAt: timeOf(kofiAt),
  };
}

/**
 * Keeps what a response says of the asker, in the fields of
 * `@/agent/contract/supporter`. `unit`: what its endpoint counts. Read by hand,
 * because the app's startup must not load the schemas.
 *
 * `asked`: when the request went out. Name it only for an answer that the server
 * reads when the request comes. One that ends a stream or a trace is read after
 * the charge, so it is as new as its arrival.
 */
export function noteSupporter(body: unknown, unit: AllowanceUnit, asked = Date.now()): void {
  const { supporter, supporterOnSale, freeTraces } = record(body);
  const free = record(freeTraces);
  if (typeof free.left === 'number') {
    useSupporter.setState({ freeTraces: { left: free.left, backAt: timeOf(free.backAt) } });
  }
  const time = supporterTimeOf(supporter);
  if (time === null) return;
  const newest = asked >= askedAt.time;
  if (newest) askedAt.time = asked;
  const sells = typeof supporterOnSale === 'boolean' && asked >= askedAt.sale;
  if (sells) askedAt.sale = asked;
  const low = allowanceOf(record(supporter).allowance);
  useSupporter.setState({
    counts: true,
    ...(sells && { sold: supporterOnSale }),
    ...(newest && time),
    // One allowance pays for both units, so an answer tells of both, and with no notice clears both.
    ...(low === null
      ? { traces: null, questions: null }
      : { [unit]: low, [OTHER[unit]]: inOtherUnit(low, unit) }),
  });
}

/** Call it before a request goes out. The result says whether the account that asked is still here. */
export function sameAccount(): () => boolean {
  const { status, user } = useSessionStore.getState();
  // The first answer about the session names the account that the server answered already.
  return () => status === 'unknown' || useSessionStore.getState().user?.userId === user?.userId;
}

/**
 * `noteSupporter` for the account that is here now: call it before the request
 * goes out. An answer that comes after a change to another account is dropped,
 * because it tells of the account that asked.
 */
export function supporterNoteFor(unit: AllowanceUnit, asked?: number): (body: unknown) => void {
  const isSame = sameAccount();
  return (body) => {
    if (isSame()) noteSupporter(body, unit, asked);
  };
}

/** Runs `forget` when this browser changes to another account. */
export function onOtherAccount(forget: (signedIn: boolean) => void): () => void {
  return useSessionStore.subscribe(({ user }, before) => {
    // The first answer about the session names the account that the server told of already.
    if (before.status === 'unknown' || user?.userId === before.user?.userId) return;
    forget(before.user === null && user !== null);
  });
}

// The sale is forgotten too: a sale for a few accounts is not one for the next asker.
// The status reads that follow a change of account, and the session of the next one, tell it again.
onOtherAccount(() => {
  askedAt.time = 0;
  askedAt.sale = 0;
  useSupporter.setState({ ...NOTHING_KNOWN, sold: false });
});

// The session names the time with no word of the allowance, so what an AI answer told of it stays.
// It names the sale too: with Ask AI turned off, nothing else tells the account menu of it.
// After the line above: another account forgets first, and then takes its own time.
useSessionStore.subscribe(({ user }, before) => {
  if (user === before.user || !user) return;
  // A session from a test or an older tab names no time of asking, and counts as asked now.
  const asked = user.supporterAskedAt ?? Date.now();
  // An AI answer and the session ask the same sale of the server, so the one asked for last is right.
  if (typeof user.supporterOnSale === 'boolean' && asked >= askedAt.sale) {
    askedAt.sale = asked;
    useSupporter.setState({ sold: user.supporterOnSale });
  }
  const time = user.supporter === undefined ? null : supporterTimeOf(user.supporter);
  // The server read an older one before the answer that the store holds, so it can lack a payment.
  if (time === null || asked < askedAt.time) return;
  askedAt.time = asked;
  useSupporter.setState(time.until === null ? { ...time, traces: null, questions: null } : time);
});

/**
 * A trace has a count of its own, and uses no Ask AI question. Only a server with the new
 * counts names free traces, also when it could not read the Supporter time.
 */
export const useTraceCounts = (): boolean => useSupporter((s) => s.counts || s.freeTraces !== null);

export function isSupporter(): boolean {
  const { until } = useSupporter.getState();
  return until !== null && until > Date.now();
}

/** Whether the allowance pays for `uses` more now, as far as the server told. */
export function covers(unit: AllowanceUnit, uses = 1): boolean {
  if (!isSupporter()) return false;
  const { [unit]: low } = useSupporter.getState();
  if (low === null) return true;
  const refilled = low.moreAt !== null && low.moreAt <= Date.now() ? 1 : 0;
  return low.left + refilled >= uses;
}

export interface SupporterNow {
  readonly counts: boolean;
  readonly sold: boolean;
  readonly until: number | null;
  readonly low: AllowanceLeft | null;
  /** The allowance pays for one more now. */
  readonly covered: boolean;
}

/** The same as `covers`, for a component. It changes by itself when the time ends or the refill comes. */
export function useSupporterNow(unit: AllowanceUnit): SupporterNow {
  const { until, low, ...server } = useSupporter(
    useShallow((s) => ({ counts: s.counts, sold: s.sold, until: s.until, low: s[unit] }))
  );
  const over = usePassed(until);
  const refilled = usePassed(low?.moreAt ?? null);
  if (until === null || over) return { ...server, until: null, low: null, covered: false };
  const now = low !== null && refilled ? { left: low.left + 1, moreAt: null } : low;
  return { ...server, until, low: now, covered: now === null || now.left > 0 };
}

/** Test seam: the store as a page load starts it. */
export function forgetSupporter(): void {
  askedAt.time = 0;
  askedAt.sale = 0;
  useSupporter.setState(NO_SERVER);
}
