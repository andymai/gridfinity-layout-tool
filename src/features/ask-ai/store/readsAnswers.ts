import { create } from 'zustand';

interface ReadsAnswers {
  /**
   * What the reader said to the reads of a card that also proposes a change, by
   * the id of its first change. The card and the bar on the preview send it.
   */
  readonly answers: Readonly<Partial<Record<string, boolean>>>;
  readonly answer: (callId: string, allow: boolean) => void;
}

export const useReadsAnswers = create<ReadsAnswers>()((set) => ({
  answers: {},
  answer: (callId, allow) => set(({ answers }) => ({ answers: { ...answers, [callId]: allow } })),
}));
