import { create } from 'zustand';

/** How a maker reached Ask AI. */
export type AskAiWay = 'button' | 'shortcut' | 'palette' | 'help' | 'menu';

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
 * the command palette, the header menu and Help. The shell sets the opener.
 */
export const useAskAiEntry = create<AskAiEntryState>()(() => ({ ask: null }));
