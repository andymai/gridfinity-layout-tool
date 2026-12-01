import { useId } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';

export interface AskAiRepliesProps {
  readonly replies: readonly string[];
  /** The question that the replies answer, when the answer asks one. */
  readonly question: string | null;
  readonly onReply: (reply: string) => void;
  /** The panel cannot send now: it condenses the chat, answers, or rests. */
  readonly disabled?: boolean;
}

/** The answers that the reader can tap; the composer stays open for an answer of their own. */
export function AskAiReplies({ replies, question, onReply, disabled = false }: AskAiRepliesProps) {
  const t = useTranslation();
  const hintId = useId();
  return (
    <div className="-mt-1 flex flex-col gap-1.5">
      <div
        role="group"
        aria-label={
          question ? t('askAi.replies.label', { question }) : t('askAi.replies.labelPlain')
        }
        aria-describedby={hintId}
        className="flex flex-wrap gap-1.5"
      >
        {replies.map((reply) => (
          <Button
            key={reply}
            size="sm"
            variant="secondary"
            className="h-auto min-h-7 py-1 text-left whitespace-normal wrap-anywhere"
            disabled={disabled}
            onClick={() => onReply(reply)}
          >
            {reply}
          </Button>
        ))}
      </div>
      <p id={hintId} className="text-xs text-content-tertiary">
        {t('askAi.replies.typeOwn')}
      </p>
    </div>
  );
}
