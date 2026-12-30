import { useEffect, useState } from 'react';
import type { Exchange } from '@/agent/client/session';
import { useLayoutStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { offerPreviewAnswer } from '@/shared/askAi/previewAnswer';
import type { AskAiAdapter } from '../../adapter';
import { useAskAiChat, useChatBridge } from '../../hooks/useAskAiChat';
import type { OpenTool } from '../../hooks/useAskAiChat';
import { useApplyMessage } from '../../hooks/useApplyMessage';
import { useChangePreview } from '../../hooks/useChangePreview';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import { useAskAiStore } from '../../store/askAiStore';
import { readsAllowed, useAskAiPrefs } from '../../store/askAiPrefs';
import { useReadsAnswers } from '../../store/readsAnswers';
import { chatSession, liveExchange } from '../../utils/askAiChat';
import type { AskAiMode } from '../../utils/askAiMode';
import { changeShown } from '../../utils/changeOutcomes';
import { cardParts, changesAnswer } from '../../utils/requestCard';

export interface AskAiChangePreviewProps {
  readonly mode: AskAiMode;
  readonly adapter: AskAiAdapter | null;
  readonly openTool?: OpenTool;
  readonly panelOpen: boolean;
  readonly coversTool: boolean;
  /** The review of another proposal has the view. */
  readonly paused: boolean;
}

const NONE: readonly Exchange[] = [];

function focusField(): void {
  const { focusQuestion, way } = useAskAiStore.getState();
  focusQuestion(way);
}

/**
 * Shows the change of the card that waits, in the tool on screen, and gives the
 * bar on that view the card's own answers. It stays while the panel is closed:
 * on a phone the panel covers the view, so the reader closes it to look.
 */
export function AskAiChangePreview({
  mode,
  adapter,
  openTool,
  panelOpen,
  coversTool,
  paused,
}: AskAiChangePreviewProps) {
  const t = useTranslation();
  const { exchanges } = useAskAiChat();
  // After a review, the change comes back with its card, not over what the review left.
  const [reviewed, setReviewed] = useState(paused);
  if (paused && !reviewed) setReviewed(true);
  if (!paused && panelOpen && reviewed) setReviewed(false);
  const waiting = paused || reviewed ? NONE : exchanges;
  const call = useChangePreview(waiting, adapter, mode, panelOpen || coversTool);

  const callId = call?.id ?? '';
  const owner = call && exchanges.find(({ request }) => request?.calls.includes(call));
  const activeLayoutId = useLayoutStore((s) => s.activeLayoutId);
  const parts = owner?.request && cardParts(owner.request.calls, mode, activeLayoutId);
  const decided = useAskAiDecisions((s) => Object.hasOwn(s.decisions, callId));
  const allowed = useAskAiPrefs(readsAllowed);
  const said = useReadsAnswers((s) => s.answers[parts?.changes[0]?.id ?? '']);
  // The card asks for the reads first, and its own buttons take that answer.
  const readsWait = parts?.readable === true && said === undefined && !allowed;
  const offers = parts && !decided && !readsWait;
  const asking = owner?.request?.state === 'asking';

  const exchangeId = owner?.id;
  const applyLabel = t(parts?.intoOpen ? 'askAi.change.makeNew' : 'askAi.change.apply');
  const sharesReads = said ?? allowed;
  const canApply = asking && parts?.applicable === true;
  useEffect(() => {
    if (!offers || exchangeId === undefined) return;
    const send = (apply: boolean): void => {
      const live = liveExchange(exchangeId);
      const request = live?.request;
      if (!live || request?.state !== 'asking') return;
      const now = cardParts(request.calls, mode, useLayoutStore.getState().activeLayoutId);
      if (!now.changes.some(({ id }) => id === callId) || (apply && !now.applicable)) return;
      void chatSession().answerRequest(live, changesAnswer(now, sharesReads, apply));
    };
    return offerPreviewAnswer({
      applyLabel,
      apply: canApply ? () => send(true) : null,
      discard: asking ? () => send(false) : null,
      focusChat: panelOpen ? focusField : null,
    });
  }, [offers, exchangeId, callId, mode, applyLabel, canApply, asking, sharesReads, panelOpen]);

  useApplyMessage(mode, panelOpen);

  useEffect(() => {
    if (asking && callId !== '') changeShown(callId);
  }, [asking, callId]);

  return call !== null && !panelOpen ? (
    <ChatBridge adapter={adapter} mode={mode} openTool={openTool} />
  ) : null;
}

/** With the panel closed, Apply still writes through the tool on screen. */
function ChatBridge({
  adapter,
  mode,
  openTool,
}: Pick<AskAiChangePreviewProps, 'adapter' | 'mode' | 'openTool'>) {
  useChatBridge(adapter, mode, openTool);
  return null;
}
