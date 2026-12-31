import type { Conversation } from '@/agent/client/history';
import { createSession, isWorking } from '@/agent/client/session';
import type {
  AskPhoto,
  BrowserCall,
  CallResult,
  Exchange,
  PassedChange,
  PreparedCall,
  Session,
  SessionState,
} from '@/agent/client/session';
import type { Rest } from '@/agent/client/sessionTypes';
import type { FeedbackDetail, OnScreen, Report } from '@/agent/contract';
import { poster } from '@/agent/client/exchange';

import { isAppDataCleared } from '@/core/storage/dataCleared';
import { trackAskAiHistoryDropped } from '@/shared/analytics/posthog/events';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { countAskAiQuestion } from '@/shared/support/kofiAsk';
import { generateUUID } from '@/shared/utils/uuid';

import { ASK_AI_ENDPOINT } from '../constants';
import { readsAllowed, useAskAiPrefs } from '@/features/ask-ai/store/askAiPrefs';
import { noteLeft, noteSaid, readerAccount, refreshAskAiStatus } from '../store/askAiStore';
import { askAiVisit } from '@/features/ask-ai/store/askAiVisit';
import { openReadFor } from '@/features/ask-ai/utils/askAiMode';
import { keepChat } from './chatPlace';
import { levelToAsk, noteAnswered } from './effort';
import { nameChat } from './chatTitle';

const CHAT_KEY = 'gridfinity:ask-ai';

/** What the chat needs from the app at the moment it asks: React context, stores, language. */
export interface ChatBridge {
  settings(): { readonly analytics: boolean; readonly locale: string };
  onScreen?(): OnScreen | undefined;
  prepareCalls(calls: readonly BrowserCall[], signal: AbortSignal): Promise<PreparedCall[]>;
  apply(call: PreparedCall, signal: AbortSignal): Promise<unknown>;
  answered?(calls: readonly PreparedCall[], results: readonly CallResult[]): void;
  stillFor?(change: PassedChange): boolean;
  declinedLabel(call: PreparedCall): string;
}

export interface ChatSnapshot {
  readonly resting: boolean;
  readonly rest: Rest | null;
  /** How full the chat is, from 0 to 1; null before its first answer. */
  readonly fill: number | null;
  readonly compacting: boolean;
  /** The condensed exchanges, for display behind the divider. */
  readonly earlier: readonly Exchange[];
  readonly exchanges: readonly Exchange[];
}

let bridge: ChatBridge | null = null;

/** The mounted panel keeps this up to date, so the chat reads the app as it is now. */
export function setChatBridge(next: ChatBridge | null): void {
  bridge = next;
}

const state: SessionState = {
  resting: false,
  fill: null,
  compacting: false,
  earlier: [],
  exchanges: [],
};

const copyExchange = (exchange: Exchange): Exchange => ({
  ...exchange,
  steps: [...exchange.steps],
  plans: { ...exchange.plans },
  request: exchange.request ? { ...exchange.request, calls: [...exchange.request.calls] } : null,
});

// The condensed messages change only when the session moves more behind the
// divider or takes a thumb on one, so a streamed answer does not copy them.
let earlierFrom: { readonly list: readonly Exchange[]; readonly thumbs: string } | null = null;
let earlierCopy: readonly Exchange[] = [];

function copyEarlier(): readonly Exchange[] {
  const thumbs = state.earlier
    .map(({ feedback, creditsBack }) => `${feedback ?? 0} ${creditsBack ?? ''}`)
    .join();
  if (earlierFrom?.list !== state.earlier || earlierFrom.thumbs !== thumbs) {
    earlierFrom = { list: state.earlier, thumbs };
    earlierCopy = state.earlier.map(copyExchange);
  }
  return earlierCopy;
}

// The session writes into `state` in place. React needs a new object for
// each change, or a memoized child keeps showing the old one.
function copy(): ChatSnapshot {
  return {
    resting: state.resting,
    rest: state.rest ?? null,
    fill: state.fill,
    compacting: state.compacting,
    earlier: copyEarlier(),
    exchanges: state.exchanges.map(copyExchange),
  };
}

let snapshot: ChatSnapshot = copy();
const listeners = new Set<() => void>();

function changed(): void {
  const last = state.exchanges.at(-1);
  if (last && (last.local || isWorking(last))) askAiVisit.asked = true;
  snapshot = copy();
  for (const listener of listeners) listener();
}

export function subscribeChat(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const chatSnapshot = (): ChatSnapshot => snapshot;

const departures = new WeakMap<AskPhoto, AbortSignal>();

/** Fires when the chat no longer holds the photo: a new chat, another chat, or cleared data. */
export function photoGone(photo: AskPhoto): AbortSignal {
  const known = departures.get(photo);
  // A Retry takes the question out of the chat for a moment, so a signal that fired is not final.
  if (known && !known.aborted) return known;
  const left = new AbortController();
  const check = (): void => {
    if ([...state.earlier, ...state.exchanges].some((exchange) => exchange.photo === photo)) return;
    listeners.delete(check);
    left.abort();
  };
  listeners.add(check);
  check();
  departures.set(photo, left.signal);
  return left.signal;
}

function sessionStore(): Storage | null {
  // The chat in memory outlives a full data clear until the page reloads.
  if (isAppDataCleared()) return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

const unavailable = (call: BrowserCall): PreparedCall => ({
  id: call.id,
  title: '',
  preview: null,
  data: null,
  unavailable: true,
});

async function keep(conversation: Conversation): Promise<void> {
  const place = await keepChat(conversation);
  if (place) await nameChat(place.id, conversation);
}

let session: Session | null = null;

const chatSettings = (): ReturnType<ChatBridge['settings']> =>
  bridge?.settings() ?? { analytics: false, locale: 'en' };

export function chatSession(): Session {
  session ??= createSession({
    door: 'app',
    state,
    changed,
    endpoint: ASK_AI_ENDPOINT,
    storageKey: CHAT_KEY,
    storage: sessionStore,
    kept: (conversation) => void keep(conversation),
    dropped: trackAskAiHistoryDropped,
    lost: (error) => captureException(error, { source: 'ask_ai_turn_lost' }),
    applyFailed: (error) => captureException(error, { source: 'ask_ai_apply_change' }),
    settings: chatSettings,
    countQuestion: () => countAskAiQuestion(),
    onScreen: () => bridge?.onScreen?.(),
    firstRead: (page) => (readsAllowed(useAskAiPrefs.getState()) ? openReadFor(page) : null),
    levelFor: (asked, moreEffort) =>
      levelToAsk(asked, moreEffort, {
        chatId: chatSession().chatId(),
        exchanges: [...state.earlier, ...state.exchanges],
      }),
    leveled: noteAnswered,
    counted: noteLeft,
    said: noteSaid,
    account: readerAccount,
    prepareCalls: (calls, signal) =>
      bridge ? bridge.prepareCalls(calls, signal) : Promise.resolve(calls.map(unavailable)),
    apply: (call, signal) =>
      bridge ? bridge.apply(call, signal) : Promise.reject(new Error('Ask AI is not open')),
    answered: (calls, results) => bridge?.answered?.(calls, results),
    stillFor: (change) => bridge?.stillFor?.(change) ?? true,
    declinedLabel: (call) => bridge?.declinedLabel(call) ?? '',
    newId: generateUUID,
  });
  return session;
}

/** The session's own exchange for a snapshot's copy, which the session's actions take. */
export function liveExchange(id: number): Exchange | undefined {
  return [...state.exchanges, ...state.earlier].find((exchange) => exchange.id === id);
}

/** Resolves true when the server took the thumb, or the reason and note of a thumbs down. */
export async function rateExchange(
  id: number,
  value: 1 | -1,
  detail?: FeedbackDetail
): Promise<boolean> {
  const live = liveExchange(id);
  if (!live) return false;
  const arrived = await chatSession().sendFeedback(live, value, detail);
  // The panel shows the balance, and a thumbs down can give credits back.
  if (detail === undefined && live.creditsBack) void refreshAskAiStatus();
  return arrived;
}

/** `unconfirmed`: PostHog can take a report and answer too late, so only a 4xx says that it did not go. */
export type ReportDelivery = 'sent' | 'refused' | 'unconfirmed';

/** Sends a report to the trace of the answer that wrote it. */
export async function sendReport(
  callId: string,
  report: Report,
  signal: AbortSignal
): Promise<ReportDelivery> {
  const from = state.exchanges.find((exchange) =>
    exchange.request?.calls.some((call) => call.id === callId)
  );
  if (!from?.traceId) return 'refused';
  const { analytics } = chatSettings();
  const sessionId = chatSession().chatId();
  const post = poster(ASK_AI_ENDPOINT, 'app');
  try {
    const body = { op: 'report', sessionId, traceId: from.traceId, analytics, ...report };
    const { ok, status } = await post(body, signal);
    if (ok) return 'sent';
    return status < 500 ? 'refused' : 'unconfirmed';
  } catch {
    return 'unconfirmed';
  }
}
