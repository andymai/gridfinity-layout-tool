import { create } from 'zustand';

export type AskAiWay = 'button' | 'shortcut' | 'palette' | 'help' | 'menu' | 'warning';

// The command lives in the Ask AI feature, which code out here cannot import.
export const ASK_AI_CHECK = '/check';

export interface AskAiRequest {
  readonly way: AskAiWay;
  /** Text for the question field. The maker sends it. */
  readonly text?: string;
}

interface AskAiEntryState {
  /** Opens Ask AI. It is null while Ask AI does not show, so each way in hides with it. */
  readonly ask: ((request: AskAiRequest) => void) | null;
}

/**
 * The way in to Ask AI for code outside its feature, which cannot import it:
 * the command palette, the header menu, Help and a warning's link. The shell
 * sets the opener.
 */
export const useAskAiEntry = create<AskAiEntryState>()(() => ({ ask: null }));
