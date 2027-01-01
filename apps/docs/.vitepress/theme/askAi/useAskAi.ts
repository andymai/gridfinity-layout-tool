import { nextTick, onBeforeUnmount, onMounted, reactive, watchEffect } from 'vue';
import { createSession } from '@/agent/client/session';
import type {
  BrowserCall,
  Exchange,
  NoticeCode,
  PreparedCall,
  RequestAnswer,
} from '@/agent/client/session';
import type { CompactEnd } from '@/agent/client/sessionTypes';
import { followChatClears } from '@/core/storage/dataCleared';
import { countAskAiQuestion } from '@/shared/support/kofiAsk';
import { readerSettings } from './consent';
import { forgetReadsForChat } from './readsConsent';
import { ASK_AI_PUBLIC, DOCKED_CLASS, DOCK_QUERY, OFF_KEY, PREVIEW_KEY } from './flags';

export { isLive, isWorking } from '@/agent/client/session';
export type { Exchange, ReaderRequest, StepKind } from '@/agent/client/session';

const ENDPOINT = '/api/docs-ask';
const CHAT_KEY = 'gridfinity-docs:ask-ai';

const NOTICES: Readonly<Record<NoticeCode, string>> = {
  refusal: 'Ask AI cannot answer this question. Ask it in another way, or search the docs.',
  truncated: 'The answer stopped before its end. Ask again for a shorter answer.',
  unfinished: 'Ask AI stopped before it wrote an answer. Ask for one change at a time.',
  resting: "Ask AI used today's share of its monthly budget. You can still search the docs.",
  // Only the app door limits one reader's questions.
  dailyLimit: 'You reached your limit of questions for today. You can still search the docs.',
  noCredits: 'Ask AI is not available now. Try again later.',
  supportersOnly: 'Ask AI is not available now. Try again later.',
  allowanceUsed: 'Ask AI is not available now. Try again later.',
  allowanceOver: 'Ask AI is not available now. Try again later.',
  rateLimited: 'You asked many questions in the last hour. Try again later.',
  tooLong: 'This chat is too long. Start a new chat.',
  busy: 'Ask AI is busy. Try again in a minute.',
  unavailable: 'Ask AI is not available now. Try again later.',
  expired: 'This request waited too long. Ask your question again.',
  failed: 'Ask AI did not answer. Try again.',
  serverFailed: 'Ask AI did not answer. Try again.',
  // The docs only open changes in the app, where the reader applies them.
  appliedRetry:
    'The changes opened in the Layout Tool, but the answer did not arrive. Retry gets the answer without opening them again.',
  appliedNoAnswer:
    'The changes opened in the Layout Tool, but the answer did not arrive. Ask again in a new chat for more help.',
  earlierDropped:
    'Ask AI could not use the earlier messages of this chat, so this answer starts a new chat.',
};

export const noticeText = (code: NoticeCode | null): string | null =>
  code === null ? null : NOTICES[code];

const COMPACT_ERRORS: Readonly<Record<CompactEnd, string | null>> = {
  done: null,
  none: null,
  ended: null,
  failed: 'Ask AI could not condense this chat. Make sure that you are online, then try again.',
  busy: NOTICES.busy,
  limited: 'You condensed chats many times in the last hour. Wait a few minutes, then try again.',
  unavailable: NOTICES.unavailable,
  serverFailed: 'Ask AI could not condense this chat. Try again.',
};

export const compactErrorText = (end: CompactEnd): string | null => COMPACT_ERRORS[end];

export const askAi = reactive({
  /** Below the dock width only: the full-screen view is showing. */
  open: false,
  /** True after the first open, so the panel stays mounted and keeps its scroll. */
  opened: false,
  available: false,
  /** The availability check is done, so the dock class can follow `available`. */
  checked: false,
  docked: false,
  resting: false,
  /** How full the chat is, from 0 to 1; null before its first answer. */
  fill: null as number | null,
  compacting: false,
  /** The condensed exchanges, shown behind the divider. */
  earlier: [] as Exchange[],
  exchanges: [] as Exchange[],
});

function store(kind: 'session' | 'local'): Storage | null {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function unavailable(call: BrowserCall): PreparedCall {
  return { id: call.id, title: 'Your data', preview: null, data: null, unavailable: true };
}

async function prepareCalls(calls: readonly BrowserCall[]): Promise<PreparedCall[]> {
  try {
    const { prepareReads } = await import('./reads');
    return await prepareReads(calls);
  } catch {
    return calls.map(unavailable);
  }
}

// Vue tracks the writes to the reactive state, so the session needs no hook.
const chat = createSession({
  state: askAi,
  changed: () => undefined,
  endpoint: ENDPOINT,
  storageKey: CHAT_KEY,
  storage: () => store('session'),
  settings: () => readerSettings(store('local')),
  countQuestion: () => countAskAiQuestion(),
  prepareCalls,
  // The card's link opens the changes in the app; this chat hears only that.
  apply: () => Promise.resolve({ outcome: 'opened' }),
  declinedLabel: (call) => (call.kind === 'change' ? 'Not opened' : 'Not shared'),
  newId: () => crypto.randomUUID(),
});

function rememberOff(off: boolean): void {
  try {
    if (off) store('local')?.setItem(OFF_KEY, '1');
    else store('local')?.removeItem(OFF_KEY);
  } catch {
    // Without the flag, a page only shifts once more while Ask AI is off.
  }
}

export async function checkAvailability(search: string): Promise<void> {
  try {
    await loadAvailability(search);
  } finally {
    askAi.checked = true;
  }
}

function rememberPreview(fromUrl: boolean): boolean {
  try {
    const session = store('session');
    if (fromUrl) session?.setItem(PREVIEW_KEY, '1');
    return session?.getItem(PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
}

async function loadAvailability(search: string): Promise<void> {
  if ((import.meta.env.VITE_SELF_HOSTED as string | undefined) === '1') return;
  const fromUrl = new URLSearchParams(search).get('ask') === '1';
  // A full or blocked store must not undo the opt-in that the URL just gave.
  const remembered = rememberPreview(fromUrl);
  if (!ASK_AI_PUBLIC && !fromUrl && !remembered) return;
  try {
    const response = await fetch(ENDPOINT, { headers: { Accept: 'application/json' } });
    if (!response.ok) return;
    const status = (await response.json()) as { enabled?: unknown; resting?: unknown };
    askAi.available = status.enabled === true;
    askAi.resting = status.resting === true;
    rememberOff(!askAi.available);
  } catch {
    return;
  }
  chat.restore();
}

export function setOpen(open: boolean): void {
  askAi.open = open && askAi.available;
  if (askAi.open) askAi.opened = true;
}

export async function closeAskAi(): Promise<void> {
  setOpen(false);
  // The page stays inert until the panel's watcher runs, and an inert button
  // takes no focus.
  await nextTick();
  document.getElementById('ask-ai-button')?.focus();
}

function onShortcut(event: KeyboardEvent): void {
  if (!askAi.available || event.altKey || !(event.metaKey || event.ctrlKey)) return;
  if (event.key.toLowerCase() !== 'i') return;
  event.preventDefault();
  if (askAi.docked) {
    document
      .querySelector<HTMLElement>('#ask-ai-panel textarea, #ask-ai-panel .panel-footer button')
      ?.focus();
  } else if (askAi.open) {
    void closeAskAi();
  } else {
    setOpen(true);
  }
}

export function useAskAiHost(): void {
  let dock: MediaQueryList | null = null;
  let stopFollowing = (): void => undefined;
  const onDockChange = (): void => {
    askAi.docked = dock?.matches ?? false;
  };
  onMounted(() => {
    dock = window.matchMedia(DOCK_QUERY);
    onDockChange();
    dock.addEventListener('change', onDockChange);
    window.addEventListener('keydown', onShortcut);
    stopFollowing = followChatClears(newChat);
    // Until the check is done, the class stays as the head script set it.
    watchEffect(() => {
      if (!askAi.checked) return;
      document.documentElement.classList.toggle(DOCKED_CLASS, askAi.available && askAi.docked);
    });
    void checkAvailability(window.location.search);
  });
  onBeforeUnmount(() => {
    dock?.removeEventListener('change', onDockChange);
    window.removeEventListener('keydown', onShortcut);
    stopFollowing();
  });
}

export const busy = (): boolean => chat.busy();
export const ask = (question: string, page: string): Promise<boolean> => chat.ask(question, page);
export const answerRequest = (target: Exchange, answer: RequestAnswer): Promise<void> =>
  chat.answerRequest(target, answer);
export const stop = (): void => chat.stop();
export const retry = (page: string): Promise<unknown> => chat.retry(page);
export const newChat = (): void => {
  forgetReadsForChat();
  chat.newChat();
};
export const compact = (focus?: string): Promise<CompactEnd> => chat.compact(focus);
export const canCompact = (): boolean => chat.canCompact();
export const sendFeedback = (target: Exchange, value: 1 | -1): void => {
  void chat.sendFeedback(target, value);
};
