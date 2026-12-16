let cleared = false;

/**
 * True from the moment another tab or a full data clear empties the storage,
 * until the page reloads. A module that holds state in memory checks it before
 * a save, or the save puts cleared data back.
 */
export const isAppDataCleared = (): boolean => cleared;

export function markAppDataCleared(): void {
  cleared = true;
}

/** @internal Test-only. */
export function _resetAppDataCleared(): void {
  cleared = false;
}

/**
 * `cleared` stops the saves of the other tabs, which still hold what storage
 * lost. `leave` makes them load the app again. A wipe at sign-out sends it only
 * once the server has signed out: a tab that starts sooner is still signed in,
 * and pulls the account back.
 */
type ClearSignal = 'cleared' | 'leave';

const CHANNEL_NAME = 'gridfinity-data-cleared';
/** One object for both directions, because a channel does not hear itself. */
let channel: BroadcastChannel | null = null;

function sendToOtherTabs(signal: ClearSignal): void {
  try {
    channel?.postMessage(signal);
  } catch {
    // The other tabs keep their page.
  }
}

export function stopSavesInOtherTabs(): void {
  sendToOtherTabs('cleared');
}

export function closeOtherTabsPages(): void {
  sendToOtherTabs('leave');
}

// The address of an open layout holds its name, so a reload is not enough.
function leavePage(): void {
  markAppDataCleared();
  window.location.replace('/');
}

/** Starts the app again in every tab, because each one still shows what was wiped. */
export function leaveWipedPages(): void {
  closeOtherTabsPages();
  leavePage();
}

/** Makes this tab follow a clear in another one. Returns a cleanup function. */
export function followClearsInOtherTabs(): () => void {
  try {
    const joined = new BroadcastChannel(CHANNEL_NAME);
    joined.onmessage = (event: MessageEvent<ClearSignal>) => {
      if (event.data === 'leave') leavePage();
      else markAppDataCleared();
    };
    channel = joined;
    return () => {
      joined.close();
      if (channel === joined) channel = null;
    };
  } catch {
    // BroadcastChannel not supported
    return () => {};
  }
}
