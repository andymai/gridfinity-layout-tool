import { create } from 'zustand';

/** What the card of a proposed change offers, for the bar on the view that previews the change. */
export interface PreviewAnswer {
  /** The words of the card's main button. */
  readonly applyLabel: string;
  /** Null while the card takes no answer, as when one is on its way. */
  readonly apply: (() => void) | null;
  readonly discard: (() => void) | null;
  /** Puts the cursor in the chat's field. Null while the chat is closed. */
  readonly focusChat: (() => void) | null;
}

/** Null while no card with an answer to give owns the preview. */
export const usePreviewAnswer = create<{ readonly answer: PreviewAnswer | null }>()(() => ({
  answer: null,
}));

/** Offers the answers of a card until the returned function runs. */
export function offerPreviewAnswer(answer: PreviewAnswer): () => void {
  usePreviewAnswer.setState({ answer });
  return () => {
    if (usePreviewAnswer.getState().answer === answer) usePreviewAnswer.setState({ answer: null });
  };
}
