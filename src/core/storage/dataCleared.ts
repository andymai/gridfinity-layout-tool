import { generateUUID } from '@/shared/utils/uuid';
import { ASK_AI_SESSION_KEY_PREFIXES, DATA_CLEAR_KEY, SEEN_CHATS_CLEAR_KEY } from './storageKeys';

/** After this long, the tab that clears is taken for gone. */
const LONGEST_CLEAR_MS = 10_000;

/** What a clear writes for the other tabs, which alone get an event for it. */
interface ClearSignal {
  /** New when a clear starts and again when it ends. */
  readonly id: string;
  /** The id that the latest clear that also removed the chats had as it did so. */
  readonly chats: string;
  readonly running: boolean;
}

let clearing = false;
let leaving = false;
let following = false;
let clearHere: Promise<void> | null = null;
let clearsBegun = 0;
let settleClearHere = (): void => undefined;

function readSignal(): ClearSignal | null {
  try {
    const value = localStorage.getItem(DATA_CLEAR_KEY);
    if (value === null) return null;
    const [id, chats = '', state] = value.split(' ');
    return { id, chats, running: state === 'running' };
  } catch {
    return null;
  }
}

/**
 * Read as the page loads, so a clear that happens while the app starts shows as
 * a change. So does one that still runs: a page that starts during a clear
 * would save back what it removes.
 */
function signalAtStart(): ClearSignal | null {
  const signal = readSignal();
  if (!signal?.running) return signal;
  return { ...signal, id: '', chats: signal.chats === signal.id ? '' : signal.chats };
}

/**
 * The browser can discard a background tab and keep its sessionStorage. When
 * that page comes back, a clear that it never followed looks like one from
 * before it opened, so each tab notes the last clear that it knew. Runs at
 * import, because the chat stores read sessionStorage as they load.
 */
function dropChatsClearedMeanwhile(): void {
  try {
    // A chat without the note is from a version that did not write one.
    const seen = sessionStorage.getItem(SEEN_CHATS_CLEAR_KEY) ?? '';
    if (seen !== (own?.chats ?? '')) clearChatSession();
  } catch {
    /* sessionStorage may be unavailable */
  }
  noteChatsClear();
}

function noteChatsClear(): void {
  try {
    sessionStorage.setItem(SEEN_CHATS_CLEAR_KEY, own?.chats ?? '');
  } catch {
    /* sessionStorage may be unavailable */
  }
}

let own = signalAtStart();
dropChatsClearedMeanwhile();

function writeSignal({ id, chats, running }: ClearSignal): void {
  localStorage.setItem(DATA_CLEAR_KEY, `${id} ${chats} ${running ? 'running' : 'done'}`);
}

function signalOtherTabs(signal: ClearSignal): void {
  try {
    writeSignal(signal);
    own = signal;
  } catch {
    // The other tabs keep their page, and an older signal must not stop this one.
    own = readSignal();
  }
}

/**
 * True once the data that this page still shows is gone, here or through
 * another tab. No database call of such a page settles any more. It reads the
 * signal itself, because a suspended or busy tab hears the event too late.
 */
export function isPageLeaving(): boolean {
  if (!leaving && following) {
    const signal = readSignal();
    leaving = signal !== null && signal.id !== own?.id;
  }
  return leaving;
}

/**
 * True from the moment a data clear starts, until the page starts again. A
 * module that holds state in memory checks it before a save, or the save puts
 * cleared data back.
 */
export const isAppDataCleared = (): boolean => clearing || isPageLeaving();

/**
 * Ends every save in this tab and every database call in the others, which
 * still hold what storage is about to lose. Use `runDataClear`, which ends it.
 */
export function beginDataClear(chats: boolean): void {
  clearing = true;
  clearsBegun += 1;
  clearHere = new Promise((resolve) => {
    settleClearHere = resolve;
  });
  const id = generateUUID();
  signalOtherTabs({ id, chats: chats ? id : (readSignal()?.chats ?? ''), running: true });
}

/** How often a clear has begun in this tab. One that began during a write shows as a change. */
export const clearsBegunHere = (): number => clearsBegun;

/** Lets the other tabs start again. `leave` ends the database calls here too. */
export function endDataClear(leave: boolean): void {
  clearing = leave;
  leaving = leave;
  signalOtherTabs({ id: generateUUID(), chats: readSignal()?.chats ?? '', running: false });
  settleClearHere();
}

/**
 * For a save that its caller takes for done, before it asks `isAppDataCleared`:
 * a clear that fails here leaves the page in use, and the save must then go on.
 * Nothing that a clear waits for may wait here.
 */
export async function clearHereEnded(): Promise<void> {
  await clearHere;
}

/** The clear that runs also starts this tab again, unless it fails in this tab. */
export class ClearRefusedError extends Error {
  override readonly name = 'ClearRefusedError';

  constructor() {
    super('Another clear of the data runs');
  }
}

function refuseIfCleared(): void {
  if (isAppDataCleared()) throw new ClearRefusedError();
}

function holdTurn(options: LockOptions): Promise<() => void> {
  return new Promise((resolve, reject) => {
    navigator.locks
      .request(DATA_CLEAR_KEY, options, async () => {
        refuseIfCleared();
        await new Promise<void>((release) => {
          setTimeout(release, LONGEST_CLEAR_MS);
          resolve(release);
        });
      })
      .catch(reject);
  });
}

/**
 * Waits until no other tab has the turn, and resolves with the function that
 * gives it back. Rejects when a clear ran meanwhile: its signal has ended the
 * database calls of this page, so a clear here would never settle. A tab can
 * also give its turn back unused, and then nothing starts this one again.
 * Browsers offer locks on secure origins only.
 */
export async function takeTurnToClear(): Promise<() => void> {
  if (!('locks' in navigator)) {
    refuseIfCleared();
    return () => undefined;
  }
  const waiting = new AbortController();
  const giveUp = setTimeout(() => waiting.abort(), LONGEST_CLEAR_MS);
  try {
    return await holdTurn({ signal: waiting.signal });
  } catch (error: unknown) {
    if (!waiting.signal.aborted) throw error;
    // A tab that the browser has put to sleep keeps its lock.
    refuseIfCleared();
    return await holdTurn({ steal: true });
  } finally {
    clearTimeout(giveUp);
  }
}

/** A restart keeps sessionStorage, so the open chat of this tab would come back. */
export function clearChatSession(): void {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i));
    for (const key of keys) {
      if (key && ASK_AI_SESSION_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        sessionStorage.removeItem(key);
      }
    }
  } catch {
    /* sessionStorage may be unavailable */
  }
}

/**
 * For a clear that has begun without the chats, because it can still fail and
 * leave them. The other tabs drop their open chats as they start again.
 */
export function clearChatsInAllTabs(): void {
  const id = generateUUID();
  signalOtherTabs({ id, chats: id, running: true });
  clearChatSession();
}

/**
 * The address of an open layout holds its name, so a reload is not enough after
 * a wipe. A clear that failed has put this page back in use, so this ends it
 * again: a question about unsaved changes could otherwise stop the restart.
 */
export function restartApp(): void {
  leaving = true;
  window.location.replace('/');
}

/**
 * For a page that shows a chat but none of the other data, so it need not start
 * again. Returns a cleanup function.
 */
export function followChatClears(dropChat: () => void): () => void {
  const follow = (): void => {
    const signal = readSignal();
    if ((signal?.chats ?? '') === (own?.chats ?? '')) return;
    own = signal;
    noteChatsClear();
    clearChatSession();
    dropChat();
  };
  window.addEventListener('storage', follow);
  document.addEventListener('visibilitychange', follow);
  follow();
  return () => {
    window.removeEventListener('storage', follow);
    document.removeEventListener('visibilitychange', follow);
  };
}

/** Makes this tab start again after a clear in another one. Returns a cleanup function. */
export function followClearsInOtherTabs(): () => void {
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  const start = (): void => {
    clearTimeout(giveUp);
    if ((readSignal()?.chats ?? '') !== (own?.chats ?? '')) clearChatSession();
    restartApp();
  };
  // The id stays, so a clear that is only slow goes on in its own tab.
  const stopWaiting = (): void => {
    const signal = readSignal();
    try {
      if (signal?.running) writeSignal({ ...signal, running: false });
    } catch {
      /* The next page waits once more. */
    }
    start();
  };
  const follow = (): void => {
    if (!isPageLeaving()) return;
    if (readSignal()?.running) giveUp ??= setTimeout(stopWaiting, LONGEST_CLEAR_MS);
    else start();
  };
  const onStorage = (event: StorageEvent): void => {
    if (event.key === DATA_CLEAR_KEY) follow();
  };
  following = true;
  window.addEventListener('storage', onStorage);
  document.addEventListener('visibilitychange', follow);
  follow();
  return () => {
    following = false;
    clearTimeout(giveUp);
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', follow);
  };
}

/** @internal Test-only. */
export function _resetAppDataCleared(): void {
  clearing = false;
  leaving = false;
  settleClearHere();
  own = signalAtStart();
}
