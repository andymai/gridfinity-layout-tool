import { create } from 'zustand';
import type { ReviewedScan } from '@/shared/scanReview/reviewedScan';

export type AskAiWay =
  | 'button'
  | 'shortcut'
  | 'palette'
  | 'help'
  | 'menu'
  | 'warning'
  | 'scan'
  | 'part'
  | 'toolbar'
  | 'whatsNew';

// The command lives in the Ask AI feature, which code out here cannot import.
export const ASK_AI_CHECK = '/check';

export interface AskAiRequest {
  readonly way: AskAiWay;
  /** Text for the question field. The maker sends it. */
  readonly text?: string;
  /** What the question is about, such as a part of the bin. It goes in front of the question that the reader has begun. */
  readonly about?: string;
  /** A scan for the question: its photo goes in the question field, and its trace is the one that Ask AI reads. */
  readonly scan?: ReviewedScan;
}

interface AskAiEntryState {
  /** Opens Ask AI. It is null while Ask AI does not show, so each way in hides with it. */
  readonly ask: ((request: AskAiRequest) => void) | null;
}

/**
 * The way in to Ask AI for code outside its feature, which cannot import it:
 * the command palette, the header menu, Help, a warning's link and the scan
 * review. The shell sets the opener.
 */
export const useAskAiEntry = create<AskAiEntryState>()(() => ({ ask: null }));
