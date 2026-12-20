import { useEffect, useId, useRef, useState } from 'react';
import { FEEDBACK_NOTE_MAX } from '@/agent/contract';
import type { FeedbackDetail, FeedbackReason } from '@/agent/contract';
import { Button, IconButton, Input, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { COARSE_TARGET } from '../../utils/coarseTarget';

export interface AskAiFeedbackProps {
  /** Resolves true when the server took the detail. */
  readonly onSend: (detail: FeedbackDetail) => Promise<boolean>;
  readonly onClose: () => void;
  readonly touch?: boolean;
}

const REASONS: readonly { readonly code: FeedbackReason; readonly key: string }[] = [
  { code: 'wrong', key: 'askAi.feedback.reason.wrong' },
  { code: 'not_asked', key: 'askAi.feedback.reason.notAsked' },
  { code: 'too_long', key: 'askAi.feedback.reason.tooLong' },
  { code: 'other', key: 'askAi.feedback.reason.other' },
];

export function AskAiFeedback({ onSend, onClose, touch = false }: AskAiFeedbackProps) {
  const t = useTranslation();
  const [reason, setReason] = useState<FeedbackReason | null>(null);
  const [note, setNote] = useState('');
  const [state, setState] = useState<'form' | 'sending' | 'failed' | 'sent'>('form');
  const card = useRef<HTMLElement>(null);
  const thanks = useRef<HTMLParagraphElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = card.current;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, []);
  // The form left with the keyboard focus in it. Without this, the next Tab starts at the top of the page.
  useEffect(() => {
    if (state === 'sent' && document.activeElement === document.body) thanks.current?.focus();
  }, [state]);
  const words = note.trim();
  const ready = reason !== null || words !== '';
  // The thanks replace the form, so an edit made while the request waits would never go.
  // Held, not disabled: a disabled control drops the keyboard focus that it holds.
  const held = state === 'sending';

  // A note is the reader's work, so the card thanks only for one that arrived, and keeps one that did not.
  async function send(): Promise<void> {
    if (!ready || held) return;
    setState('sending');
    const arrived = await onSend({
      ...(reason ? { reason } : {}),
      ...(words ? { note: words } : {}),
    });
    setState(arrived ? 'sent' : 'failed');
  }

  return (
    <section
      ref={card}
      className="animate-fade-in-up rounded-xl border border-stroke-subtle bg-surface/50 p-3.5"
    >
      {state === 'sent' ? (
        <p
          ref={thanks}
          role="status"
          tabIndex={-1}
          className="text-xs leading-5 text-content-secondary outline-none!"
        >
          {t('askAi.feedback.thanks')}
        </p>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <h3 id={titleId} className="flex-1 text-sm leading-5 font-semibold text-content">
              {t('askAi.feedback.title')}
            </h3>
            <IconButton
              size="sm"
              touchTarget={touch}
              aria-label={t('common.close')}
              className={cn('-my-1 -mr-1 h-7 w-7 text-content-tertiary', COARSE_TARGET)}
              onClick={onClose}
            >
              <svg
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.6}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </IconButton>
          </div>
          <div role="group" aria-labelledby={titleId} className="mt-2 grid grid-cols-2 gap-1.5">
            {REASONS.map(({ code, key }) => (
              <Button
                key={code}
                size="sm"
                variant="secondary"
                aria-pressed={reason === code}
                aria-disabled={held || undefined}
                className={cn(
                  'h-auto min-h-7 px-2 py-1 aria-disabled:opacity-60',
                  reason === code && 'border-accent bg-accent-muted text-accent',
                  COARSE_TARGET
                )}
                onClick={() => {
                  if (!held) setReason(reason === code ? null : code);
                }}
              >
                {t(key)}
              </Button>
            ))}
          </div>
          <form
            className="mt-2 flex items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <Input
              size="sm"
              fullWidth
              value={note}
              readOnly={held}
              maxLength={FEEDBACK_NOTE_MAX}
              aria-label={t('askAi.feedback.note')}
              placeholder={t('askAi.feedback.note')}
              wrapperClassName="pointer-coarse:h-11"
              onChange={(event) => setNote(event.target.value)}
            />
            <Button
              type="submit"
              size="sm"
              variant="primary"
              aria-disabled={!ready || held || undefined}
              // The question field has a Send button too, so this one says what it sends.
              aria-label={t('askAi.feedback.send')}
              className={cn('h-7 flex-none px-2.5', COARSE_TARGET)}
            >
              {t('askAi.send')}
            </Button>
          </form>
          {state === 'failed' && (
            <p role="alert" className="mt-2 text-xs leading-4 text-error">
              {t('askAi.feedback.failed')}
            </p>
          )}
          <p className="mt-2 text-xs leading-4 text-content-tertiary">
            {t('askAi.feedback.privacy')}
          </p>
        </>
      )}
    </section>
  );
}
