import { create } from 'zustand';
import { apiFetch } from '@/core/sync/apiFetch';
import { signInUrl } from '@/core/sync/session/sessionApi';
import type { AuthProvider } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import {
  trackSupporterCancelled,
  trackSupporterCheckout,
  trackSupporterChoice,
  trackSupporterPaid,
  trackSupporterSheet,
} from '@/shared/analytics/posthog/events';
import type { SupporterSheetFrom } from '@/shared/analytics/posthog/events';
import { openDesignId } from '@/shared/utils/communityReturnPath';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';
import { markingSignInTab, onReturn } from './returnTab';
import type { ReturnKind } from './returnTab';
import {
  isSupporter,
  noteSupporter,
  onOtherAccount,
  sameAccount,
  supporterTimeOf,
  useSupporter,
} from './supporterStore';

export const PRODUCT_IDS = ['pass7', 'pass30', 'pass90'] as const;
export type ProductId = (typeof PRODUCT_IDS)[number];

/** The choice that the sheet marks as the usual one. */
export const USUAL: ProductId = 'pass30';

export interface Product {
  readonly id: ProductId;
  readonly days: number;
  /** In the smallest unit of the currency. */
  readonly price: { readonly amount: number; readonly currency: string };
}

export interface Offer {
  readonly products: readonly Product[];
  /** About what a new Supporter can use at once. */
  readonly start: Uses;
  /** About what each day adds. */
  readonly aDay: Uses;
}

interface Uses {
  readonly traces: number;
  readonly questions: number;
}

/** What can wait for the payment, and start by itself after it. */
export type Waiting = 'trace' | 'question';

/** Why the choices show again. */
export type ChoiceNote = 'failed' | 'cancelled' | 'notPaid';

export type CheckoutStage =
  | { readonly at: 'choose'; readonly note: ChoiceNote | null }
  | { readonly at: 'opening' }
  | { readonly at: 'signIn'; readonly url: string; readonly blocked: boolean }
  | {
      readonly at: 'waiting';
      readonly url: string;
      /** The browser opened no tab, so the maker must open it with a link. */
      readonly blocked: boolean;
      /** When the payment page said that it is done, in epoch ms. The time can arrive later. */
      readonly paidAt: number | null;
    };

interface CheckoutState {
  readonly offer: Offer | null;
  readonly offerFailed: boolean;
  readonly choice: ProductId;
  readonly stage: CheckoutStage;
  /** What starts by itself when the time arrives. Null: nothing, as before the maker presses Pay. */
  readonly goesOn: Waiting | null;
}

const START: CheckoutState = {
  offer: null,
  offerFailed: false,
  choice: USUAL,
  stage: { at: 'choose', note: null },
  goesOn: null,
};

export const useCheckout = create<CheckoutState>(() => START);

const ENDPOINT = '/api/credits';
const LIMIT_MS = 20_000;
const CHECK_MS = 3_000;
/** While the maker does not wait in front of the sheet. */
const QUIET_CHECK_MS = 15_000;
const WATCH_MS = 30 * 60_000;
/** After that, while the sheet still shows. */
const LATE_CHECK_MS = 60_000;
/** After the maker comes back. Stripe's webhook is usually faster than that. */
const BACK_MS = 6_000;

interface Opened {
  readonly product: ProductId;
  readonly url: string;
}

/** `full`: the account can use all that the offer names for the start. */
type OnSupporter = (here: boolean, full: boolean) => void;

/** The sheet on screen. Null: it closed or it thanks the maker, and a payment can still arrive. */
let sheet: { readonly waits: Waiting | undefined; readonly onSupporter: OnSupporter } | null = null;
/** Tells the maker of a payment that arrives after the sheet closed. */
let tellLater: (() => void) | null = null;
/** The maker pressed Pay or Sign in on this sheet. Without that, time that arrives sends nothing of theirs. */
let pressed = false;
/** The end of the account's time before the payment, or 0. Null: nothing told it yet. */
let before: number | null = null;
/** No answer named the offer for this sheet and this account yet. */
let unread = true;
/** The payment page that the account opened last. */
let opened: Opened | null = null;
let watchEnds = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let backTimer: ReturnType<typeof setTimeout> | null = null;
let stopListening: (() => void) | null = null;

function press(now: boolean): void {
  pressed = now;
  useCheckout.setState({ goesOn: now ? (sheet?.waits ?? null) : null });
}

const stageNow = (): CheckoutStage => useCheckout.getState().stage;

function choices(note: ChoiceNote | null): void {
  useCheckout.setState({ stage: { at: 'choose', note } });
  // With no payment page open, nothing can arrive.
  if (opened === null) stopWatching();
}

/** Starts to wait for bought days that end later than the ones that the account has. */
function expectLaterEnd(): void {
  before = isSupporter() ? (useSupporter.getState().boughtUntil ?? 0) : null;
  unread = true;
}

function clear(waiting: ReturnType<typeof setTimeout> | null): null {
  if (waiting !== null) clearTimeout(waiting);
  return null;
}

function stopWatching(): void {
  timer = clear(timer);
  backTimer = clear(backTimer);
  watchEnds = 0;
  opened = null;
  if (sheet !== null) return;
  stopListening?.();
  stopListening = null;
}

const isProduct = (value: unknown): value is Product => {
  const { id, days, price } = (value ?? {}) as Partial<Product>;
  return (
    PRODUCT_IDS.some((known) => known === id) &&
    typeof days === 'number' &&
    typeof price?.amount === 'number' &&
    typeof price.currency === 'string'
  );
};

const isUses = (value: unknown): value is Uses => {
  const { traces, questions } = (value ?? {}) as Partial<Uses>;
  return typeof traces === 'number' && typeof questions === 'number';
};

function offerOf({ products: named, start, aDay }: Answer): Offer | null {
  const products = Array.isArray(named) ? named.filter(isProduct) : [];
  return products.length > 0 && isUses(start) && isUses(aDay) ? { products, start, aDay } : null;
}

interface Answer {
  readonly products?: unknown;
  readonly start?: unknown;
  readonly aDay?: unknown;
  /** Absent: the server could not read it. */
  readonly supporter?: { readonly until: string; readonly allowance?: { left: number } } | null;
}

async function read(): Promise<Answer | null> {
  try {
    const response = await apiFetch(ENDPOINT, { signal: timeoutSignal(LIMIT_MS) });
    return response.ok ? ((await response.json()) as Answer) : null;
  } catch {
    return null;
  }
}

function arrive(answer: Answer, full: boolean): void {
  const paid = opened?.product;
  const end = sheet?.onSupporter;
  sheet = null;
  stopWatching();
  noteSupporter(answer, 'traces');
  useCheckout.setState({ stage: START.stage });
  if (paid !== undefined) trackSupporterPaid({ product: paid });
  if (end) end(pressed, full);
  else tellLater?.();
}

function showOffer(offer: Offer | null): void {
  const { offer: shown, choice } = useCheckout.getState();
  if (offer === null) {
    if (shown === null) useCheckout.setState({ offerFailed: true });
    return;
  }
  const sells = (id: ProductId): boolean => offer.products.some((item) => item.id === id);
  // A later answer can leave out a price that Stripe did not give in time, and the choice must stay.
  const adds = shown === null || shown.products.every(({ id }) => sells(id));
  if (!unread && !adds) return;
  unread = false;
  useCheckout.setState({
    offer,
    offerFailed: false,
    choice: sells(choice) ? choice : offer.products[0].id,
  });
}

/** Reads the offer and the account's time, and goes on when time arrived. */
async function check(): Promise<void> {
  const isSame = sameAccount();
  const answer = await read();
  // An answer about another account says nothing of this one.
  if (!isSame()) return;
  if (sheet === null && watchEnds === 0) return;
  showOffer(answer && offerOf(answer));
  if (!answer || answer.supporter === undefined) return;
  const time = supporterTimeOf(answer.supporter);
  const usable = (time?.until ?? 0) > 0 && answer.supporter?.allowance?.left !== 0;
  // A payment moves the end of the bought days. The last day stays where a membership ends later.
  const bought = time?.boughtUntil ?? 0;
  if (before === null ? usable : bought > before) {
    // A payment fills the allowance again. Time that the account had before can be partly used.
    const paid = (before !== null || opened !== null) && answer.supporter?.allowance === undefined;
    arrive(answer, paid && time?.member === false && !time.noEnd);
  } else before ??= bought;
}

/** Asks again and again, faster while the maker waits in front of the sheet. */
function watch(): void {
  timer = clear(timer);
  if (watchEnds === 0) return;
  const late = Date.now() > watchEnds;
  if (late) {
    if (sheet === null) return stopWatching();
    const stage = stageNow();
    if (stage.at === 'signIn') return choices(null);
    // The payment page can still be paid, so it stays the one for its choice.
    if (stage.at === 'waiting' && stage.paidAt === null) choices('notPaid');
  }
  const waits = sheet !== null && stageNow().at !== 'choose';
  const usual = waits ? CHECK_MS : QUIET_CHECK_MS;
  timer = setTimeout(() => void ask().finally(watch), late ? LATE_CHECK_MS : usual);
}

/** While the maker signs in, the news is the session, and its change reads the offer. */
const ask = (): Promise<void> =>
  stageNow().at === 'signIn' ? useSessionStore.getState().refresh() : check();

function waitForTab(stage: CheckoutStage): void {
  useCheckout.setState({ stage });
  watchEnds = Date.now() + WATCH_MS;
  watch();
}

function hear(kind: ReturnKind): void {
  if (kind === 'signedIn') {
    void useSessionStore.getState().refresh();
    return;
  }
  const stage = stageNow();
  if (kind === 'cancelled') {
    press(false);
    if (stage.at === 'waiting')
      trackSupporterCancelled({ product: useCheckout.getState().choice, how: 'page' });
    if (stage.at === 'waiting' || (stage.at === 'choose' && stage.note === 'notPaid'))
      choices('cancelled');
    return;
  }
  if (opened !== null) {
    backTimer = clear(backTimer);
    waitForTab({ at: 'waiting', url: opened.url, blocked: false, paidAt: Date.now() });
  }
  void ask();
}

let away = false;
let returns = 0;

/** The browser does not say when the other tab closes, so a return with no payment ends the wait. */
function look(): void {
  backTimer = clear(backTimer);
  if (document.visibilityState !== 'visible') {
    away = true;
    return;
  }
  if (!away) return;
  away = false;
  const own = ++returns;
  if (watchEnds === 0) return;
  const asked = ask();
  const stage = stageNow();
  const giveUp = (): void => {
    if (away || own !== returns || stageNow() !== stage) return;
    if (stage.at === 'signIn') choices(null);
    if (stage.at !== 'waiting' || stage.paidAt !== null) return;
    trackSupporterCancelled({ product: useCheckout.getState().choice, how: 'return' });
    choices('notPaid');
  };
  // The answer can name the payment, however slow it is.
  backTimer = setTimeout(() => void asked.finally(giveUp), BACK_MS);
}

function listen(): () => void {
  const stopReturns = onReturn(hear);
  const stopSession = onOtherAccount((signedIn) => {
    // The payment page belongs to the account before.
    stopWatching();
    if (sheet === null) return;
    expectLaterEnd();
    const { at } = stageNow();
    // The session already told the store of the time of an account that signs in from the sheet, and that time is what the sheet is for.
    if (signedIn && at === 'signIn') before = null;
    if (at !== 'signIn') press(false);
    if (at !== 'choose') choices(null);
    void check();
  });
  document.addEventListener('visibilitychange', look);
  return () => {
    stopReturns();
    stopSession();
    document.removeEventListener('visibilitychange', look);
  };
}

/**
 * Starts the flow for a sheet on screen. `onSupporter` runs one time, when the account has time to use.
 * `here` says that the maker pressed Pay or Sign in on this sheet, and not in another tab.
 * `onLater` runs in its place when the payment arrives after the sheet closed.
 */
export function openCheckout({
  from,
  waits,
  onSupporter,
  onLater,
}: {
  readonly from: SupporterSheetFrom;
  readonly waits?: Waiting | undefined;
  readonly onSupporter: OnSupporter;
  readonly onLater: () => void;
}): () => void {
  const own = { waits, onSupporter };
  sheet = own;
  tellLater = onLater;
  press(false);
  expectLaterEnd();
  stopListening ??= listen();
  const { status, refresh } = useSessionStore.getState();
  const shown = (): void =>
    trackSupporterSheet({
      from,
      signed_in: useSessionStore.getState().status === 'authenticated',
    });
  // Not every page that shows the sheet reads the session by itself.
  if (status === 'unknown') void refresh().finally(shown);
  else shown();
  void check();
  return () => {
    if (sheet !== own) return;
    sheet = null;
    backTimer = clear(backTimer);
    choices(null);
  };
}

export function reloadOffer(): Promise<void> {
  useCheckout.setState({ offerFailed: false });
  return check();
}

export function chooseProduct(choice: ProductId): void {
  const now = useCheckout.getState();
  // A payment page on its way is for the choice of the click.
  if (choice === now.choice || now.stage.at !== 'choose') return;
  useCheckout.setState({ choice });
  trackSupporterChoice({ product: choice });
}

type Payment = { readonly url: string } | 'signedOut' | 'failed';

async function startPayment(tool: string, product: ProductId): Promise<Payment> {
  try {
    const response = await apiFetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tool,
        design: openDesignId(tool),
        product,
        waits: useCheckout.getState().goesOn ?? undefined,
      }),
      signal: timeoutSignal(LIMIT_MS),
    });
    if (response.status === 401) return 'signedOut';
    const { url } = (await response.json()) as { url?: unknown };
    return response.ok && typeof url === 'string' && url.startsWith('https://')
      ? { url }
      : 'failed';
  } catch {
    return 'failed';
  }
}

/** Opens the payment page for the choice. Call it in the click, or the browser blocks the tab. */
export async function payForChoice(
  tool: 'layout' | 'designer' | 'baseplate',
  opening: string
): Promise<void> {
  const { choice, stage } = useCheckout.getState();
  if (stage.at !== 'choose') return;
  press(true);
  trackSupporterCheckout({ product: choice });
  if (opened?.product === choice) {
    const { url } = opened;
    const blocked = window.open(url, '_blank') === null;
    waitForTab({ at: 'waiting', url, blocked, paidAt: null });
    return;
  }
  const tab = window.open('', '_blank');
  // Stripe's page takes a moment, and an empty tab looks broken.
  if (tab) {
    tab.document.title = opening;
    tab.document.body.textContent = opening;
  }
  const opens: CheckoutStage = { at: 'opening' };
  useCheckout.setState({ stage: opens });
  const payment = await startPayment(tool, choice);
  // The sheet closed, or the account changed.
  if (stageNow() !== opens) {
    tab?.close();
    return;
  }
  if (typeof payment === 'string') {
    tab?.close();
    choices(payment === 'failed' ? 'failed' : null);
    if (payment === 'signedOut') await useSessionStore.getState().refresh();
    return;
  }
  const { url } = payment;
  const blocked = tab === null || tab.closed;
  if (!blocked) tab.location.replace(url);
  opened = { product: choice, url };
  waitForTab({ at: 'waiting', url, blocked, paidAt: null });
}

/** Opens the provider's page. Call it in the click, or the browser blocks the tab. */
export function signInForChoice(provider: AuthProvider): void {
  if (stageNow().at !== 'choose') return;
  press(true);
  const url = signInUrl(provider);
  const blocked = markingSignInTab(() => window.open(url, '_blank')) === null;
  waitForTab({ at: 'signIn', url, blocked });
}

/** The maker's own way back. A payment that lands later still counts, but starts nothing. */
export function backToChoices(): void {
  const { stage, choice } = useCheckout.getState();
  if (stage.at === 'choose') return;
  press(false);
  if (stage.at === 'waiting') trackSupporterCancelled({ product: choice, how: 'button' });
  choices(null);
}

/** Test seam: the flow as a page load starts it. */
export function forgetCheckout(): void {
  sheet = null;
  tellLater = null;
  before = null;
  away = false;
  stopWatching();
  useCheckout.setState(START);
}
