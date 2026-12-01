// Per tab, like the docs chat itself, and gone with New chat. The app's chat
// is another chat, so it keeps its own choice under its own key.
const READS_CHAT_KEY = 'gridfinity-docs:ask-ai-reads-chat';

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** The reader chose Allow for this chat, so reads in this chat go without a card. */
export function readsAllowedForChat(): boolean {
  try {
    return session()?.getItem(READS_CHAT_KEY) === '1';
  } catch {
    return false;
  }
}

export function allowReadsForChat(): void {
  try {
    session()?.setItem(READS_CHAT_KEY, '1');
  } catch {
    // A blocked store asks again on the next read.
  }
}

/** A new chat asks again. */
export function forgetReadsForChat(): void {
  try {
    session()?.removeItem(READS_CHAT_KEY);
  } catch {
    // Nothing was stored.
  }
}

interface ReadsCard {
  readonly allowed: boolean;
  readonly loading: boolean;
  readonly readable: boolean;
  readonly opensChanges: boolean;
}

/**
 * A card that reads only goes without asking once the reader allowed reads for
 * this chat. It stays hidden while its reads load, so it does not flash. A card
 * that also opens changes, or that has nothing this browser can read, still
 * shows when the reads load.
 */
export const readsGoWithoutCard = (card: ReadsCard): boolean =>
  card.allowed && (card.loading || (card.readable && !card.opensChanges));
