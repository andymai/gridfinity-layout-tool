import { generateUUID } from '@/shared/utils/uuid';

/** Each clear writes a new value here. A storage event reaches only the other tabs. */
const SIGNAL_KEY = 'gridfinity-data-cleared';

let clearing = false;
let leaving = false;
let following = false;

function readSignal(): string | null {
  try {
    return localStorage.getItem(SIGNAL_KEY);
  } catch {
    return null;
  }
}

/** Read as the page loads, so a clear that happens while the app starts shows as a change. */
let ownSignal = readSignal();

/**
 * True once the data that this page still shows is gone, here or through
 * another tab. No database call of such a page settles any more. It reads the
 * signal itself, because a suspended or busy tab hears the event too late.
 */
export function isPageLeaving(): boolean {
  if (!leaving && following) {
    const signal = readSignal();
    leaving = signal !== null && signal !== ownSignal;
  }
  return leaving;
}

/**
 * True from the moment a full data clear starts, until the page reloads. A
 * module that holds state in memory checks it before a save, or the save puts
 * cleared data back.
 */
export const isAppDataCleared = (): boolean => clearing || isPageLeaving();

export function markAppDataCleared(): void {
  clearing = true;
}

/**
 * Ends every save in this tab and sends the other tabs to a new start, because
 * each one still holds what storage lost. The caller must leave this page.
 */
export function announceDataCleared(): void {
  leaving = true;
  ownSignal = generateUUID();
  try {
    localStorage.setItem(SIGNAL_KEY, ownSignal);
  } catch {
    // The other tabs keep their page.
  }
}

/** The address of an open layout holds its name, so a reload is not enough after a wipe. */
export function restartApp(): void {
  window.location.replace('/');
}

/** Makes this tab start again after a clear in another one. Returns a cleanup function. */
export function followClearsInOtherTabs(): () => void {
  const follow = (): void => {
    if (isPageLeaving()) restartApp();
  };
  const onStorage = (event: StorageEvent): void => {
    if (event.key === SIGNAL_KEY) follow();
  };
  following = true;
  window.addEventListener('storage', onStorage);
  document.addEventListener('visibilitychange', follow);
  follow();
  return () => {
    following = false;
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', follow);
  };
}

/** @internal Test-only. */
export function _resetAppDataCleared(): void {
  clearing = false;
  leaving = false;
  ownSignal = readSignal();
}
