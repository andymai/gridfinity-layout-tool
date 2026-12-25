import { useEffect } from 'react';
import type { AskFrom } from '@/agent/contract/askFacts';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { chatSession } from '@/features/ask-ai/utils/askAiChat';

/** Sends a question that was asked beside the work, or keeps it in the question field while another one is there. */
export function useOutgoingQuestion(
  isFree: boolean,
  send: (question: string, from: AskFrom) => void,
  focusField: () => void
): void {
  const waiting = useAskAiStore((s) => s.outgoing);
  useEffect(() => {
    // From the store, because a second run of the effect must not send it again.
    const { outgoing, hold } = useAskAiStore.getState();
    if (waiting === null || outgoing === null) return;
    useAskAiStore.setState({ outgoing: null, held: outgoing });
    if (isFree && !chatSession().busy()) {
      send(outgoing.text, outgoing.way ?? 'part');
      return;
    }
    hold(outgoing);
    focusField();
  }, [waiting, isFree, send, focusField]);
}
