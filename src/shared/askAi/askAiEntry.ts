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

/** As the server takes it. */
export const ASK_AI_QUESTION_MAX = 1000;

/** The part of the bin or the baseplate that a question was asked at. */
export interface AskedPart {
  /** The `designSession` of its design, as an unsaved design has no id. A baseplate has none and sends 0. */
  readonly session: number;
  readonly key: string;
}

export interface AskAiRequest {
  readonly way: AskAiWay;
  /** Text for the question field. The maker sends it. */
  readonly text?: string;
  /** The text is a whole question, so it goes at once. It waits in the field if something else is there. */
  readonly send?: boolean;
  /** The part that the question is about, because another one can be selected when the design is read. */
  readonly part?: AskedPart;
  /** A scan for the question: its photo goes in the question field, and its trace is the one that Ask AI reads. */
  readonly scan?: ReviewedScan;
}

interface AskAiEntryState {
  /** Opens Ask AI. It is null while Ask AI does not show, so each way in hides with it. */
  readonly ask: ((request: AskAiRequest) => void) | null;
  /** A question about a part, typed beside it and not sent. A click beside the model closes its field. */
  readonly begun: string;
}

/**
 * The way in to Ask AI for code outside its feature, which cannot import it:
 * the command palette, the header menu, Help, a warning's link and the scan
 * review. The shell sets the opener.
 */
export const useAskAiEntry = create<AskAiEntryState>()(() => ({ ask: null, begun: '' }));
