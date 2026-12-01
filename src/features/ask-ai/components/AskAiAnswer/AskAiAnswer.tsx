import { useEffect, useRef, useState } from 'react';
import { answerReplies, answerSegments, plainAnswer, replyQuestion } from '@/agent/client/render';
import type { ShowMe } from '@/agent/client/render';
import { isLive } from '@/agent/client/session';
import type { Exchange, RequestAnswer } from '@/agent/client/session';
import type { PlanView } from '@/agent/contract';
import { Button, IconButton, cn } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import { modeOf } from '../../utils/askAiMode';
import type { AskAiMode } from '../../utils/askAiMode';
import { stepSentence, stepText } from '../../utils/stepText';
import { AskAiDecisionRow } from '../AskAiDecisionRow';
import { AskAiPlanCard } from '../AskAiPlanCard';
import { AskAiReplies } from '../AskAiReplies';
import { AskAiRequestCard } from '../AskAiRequestCard';

export interface AskAiAnswerProps {
  readonly exchange: Exchange;
  readonly last: boolean;
  /** Plans from every turn: a follow-up may show an earlier plan by its handle. */
  readonly plans: Readonly<Record<string, PlanView>>;
  readonly showMe?: ShowMe;
  readonly onShowMe: (label: string) => void;
  readonly onAnswer: (answer: RequestAnswer) => void;
  readonly onRetry: () => void;
  readonly onFeedback: (value: 1 | -1) => void;
  readonly onOpenPlan: (plan: PlanView) => void;
  /** Tag the question with the tool it was asked in, once a chat spans tools. */
  readonly showMode?: boolean;
  /** The tool on screen now, where a change card can apply. */
  readonly toolMode?: AskAiMode;
  /** Sends a tapped reply as the reader's next question; left out while the composer is in use. */
  readonly onReply?: (reply: string) => void;
  readonly replyDisabled?: boolean;
}

const TOOL_NAMES: Record<AskAiMode, string> = {
  layout: 'toolSwitcher.layout',
  designer: 'toolSwitcher.binDesigner',
  baseplate: 'toolSwitcher.baseplateGenerator',
};

// The answer is HTML from render.ts, which escapes all raw HTML but <kbd>.
// These classes style what Markdown makes inside it.
const ANSWER_HTML = cn(
  'text-sm leading-relaxed text-content',
  '[&_p]:my-2 [&_ul]:my-2 [&_ol]:my-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5',
  '[&_a]:text-accent [&_a]:underline [&_a]:underline-offset-2',
  '[&_code]:rounded [&_code]:bg-surface-secondary [&_code]:px-1 [&_code]:text-[0.9em]',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-surface-secondary [&_pre]:p-2 [&_pre]:text-xs',
  '[&_table]:block [&_table]:overflow-x-auto [&_table]:text-xs [&_td]:border [&_td]:border-stroke-subtle [&_td]:px-2 [&_th]:border [&_th]:border-stroke-subtle [&_th]:px-2',
  '[&_kbd]:rounded [&_kbd]:border [&_kbd]:border-stroke [&_kbd]:px-1 [&_kbd]:font-mono [&_kbd]:text-[0.85em]',
  '[&_.ui-label]:rounded [&_.ui-label]:bg-surface-elevated [&_.ui-label]:px-1 [&_.ui-label]:font-medium',
  // A label that Show me can jump to is a chip, with the host's arrow after it.
  '[&_.ui-label-show]:inline-flex [&_.ui-label-show]:cursor-pointer [&_.ui-label-show]:items-center [&_.ui-label-show]:gap-1 [&_.ui-label-show]:rounded-md [&_.ui-label-show]:border [&_.ui-label-show]:border-stroke [&_.ui-label-show]:bg-surface-elevated [&_.ui-label-show]:py-px [&_.ui-label-show]:pr-1.5 [&_.ui-label-show]:pl-[7px] [&_.ui-label-show]:align-[1px] [&_.ui-label-show]:text-xs [&_.ui-label-show]:leading-[18px] [&_.ui-label-show]:transition-colors [&_.ui-label-show:hover]:border-stroke-strong [&_.ui-label-show_svg]:text-accent',
  '[&_.code-block]:my-2 [&_.code-block]:grid [&_.copy-code]:justify-self-end [&_.copy-code]:text-xs [&_.copy-code]:text-content-secondary'
);

export function AskAiAnswer({
  exchange,
  last,
  plans,
  showMe,
  onShowMe,
  onAnswer,
  onRetry,
  onFeedback,
  onOpenPlan,
  showMode = false,
  toolMode = 'layout',
  onReply,
  replyDisabled = false,
}: AskAiAnswerProps) {
  const t = useTranslation();
  const [showSteps, setShowSteps] = useState(false);
  const [copied, setCopied] = useState(false);
  const live = isLive(exchange);
  const mode = modeOf(exchange.page);
  // A request that failed without a connection says so, and what to do.
  const notice =
    exchange.notice === 'failed' && typeof navigator !== 'undefined' && !navigator.onLine
      ? 'offline'
      : exchange.notice;
  const segments = answerSegments(exchange.text, {
    streaming: live,
    // The app has no docs captures; their lines drop out.
    isCapture: () => false,
    isPlan: (handle) => Object.hasOwn(plans, handle),
    siteLinksOnly: exchange.personal,
    showMe,
    copyLabel: t('askAi.copy'),
  });
  // Only the newest answer takes a reply: an older one asked about a chat that went on.
  const replies = last && exchange.status === 'done' ? answerReplies(exchange.text) : [];
  const { locale } = useLocale();
  const summary = stepSentence(exchange.steps, t, locale);
  const failedOnly = exchange.steps.every((step) => step.state === 'error');

  // The buttons and links in the HTML are real buttons and links; one
  // listener on their container handles their clicks.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const onClick = (event: MouseEvent): void => {
      const target = event.target as HTMLElement;
      const chip = target.closest<HTMLElement>('[data-show-me]');
      if (chip?.dataset.showMe) {
        onShowMe(chip.dataset.showMe);
        return;
      }
      const copyCode = target.closest<HTMLButtonElement>('button[data-copy-code]');
      if (copyCode) {
        const code = copyCode.parentElement?.querySelector('code')?.textContent ?? '';
        void navigator.clipboard.writeText(code).catch(() => undefined);
        return;
      }
      // The docs are a site of their own, so a docs link opens beside the app.
      const docs = target.closest<HTMLAnchorElement>('a[data-docs-link]');
      if (docs) {
        event.preventDefault();
        window.open(docs.getAttribute('href') ?? '/docs', '_blank', 'noopener');
      }
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, [onShowMe]);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(plainAnswer(exchange.text));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <article className="mb-6 flex flex-col gap-3.5">
      <div className="ml-auto flex max-w-[85%] flex-col items-end gap-1">
        {showMode && mode && (
          <span className="px-1 text-micro text-content-tertiary">
            {t('askAi.inTool', { tool: t(TOOL_NAMES[mode]) })}
          </span>
        )}
        {exchange.photo && (
          <img
            src={`data:image/jpeg;base64,${exchange.photo.data}`}
            alt={t('askAi.photo.alt')}
            className="max-h-32 max-w-full rounded-[12px] border border-stroke object-contain"
          />
        )}
        <p className="w-fit rounded-[12px_12px_4px_12px] border border-stroke bg-surface-elevated px-3 py-2 text-sm leading-5 break-words whitespace-pre-wrap text-content">
          {exchange.question}
        </p>
      </div>

      {summary && !live && (
        <Button
          size="sm"
          variant="ghost"
          className="-ml-1.5 h-auto self-start px-1.5 py-0.5 text-left font-normal whitespace-normal text-content-tertiary"
          aria-expanded={showSteps}
          onClick={() => setShowSteps(!showSteps)}
        >
          <svg
            viewBox="0 0 16 16"
            className={cn('h-3.5 w-3.5 flex-none', failedOnly ? 'text-error' : 'text-success')}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={failedOnly ? 'M4.5 4.5l7 7M11.5 4.5l-7 7' : 'M3.5 8.5l3 3 6-7'} />
          </svg>
          {summary}
          <svg
            viewBox="0 0 16 16"
            className={cn(
              'h-3 w-3 flex-none transition-transform duration-(--motion-fast)',
              showSteps && 'rotate-90'
            )}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 4l4 4-4 4" />
          </svg>
        </Button>
      )}
      {exchange.steps.length > 0 && (live || showSteps) && (
        <ol
          className={cn('space-y-0.5 text-xs text-content-secondary', !live && '-mt-2 pl-5')}
          aria-label={t('askAi.steps')}
        >
          {exchange.steps.map((step) => (
            <li key={step.id} className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  'h-1.5 w-1.5 flex-none rounded-full',
                  step.state === 'running' && 'animate-pulse bg-accent motion-reduce:animate-none',
                  step.state === 'done' && 'bg-success',
                  step.state === 'error' && 'bg-danger',
                  step.state === 'waiting' && 'bg-warning'
                )}
              />
              {stepText(step, t)}
            </li>
          ))}
        </ol>
      )}

      {exchange.request && (
        <AskAiRequestCard request={exchange.request} onAnswer={onAnswer} toolMode={toolMode} />
      )}
      {/* While a card asks, it is the live answer; the row it leaves comes after. */}
      {!exchange.request &&
        exchange.steps
          .filter((step) => step.kind === 'change')
          .map((step) => <AskAiDecisionRow key={step.id} callId={step.id} toolMode={toolMode} />)}

      {live && !exchange.text && (
        <p className="animate-pulse text-sm text-content-secondary motion-reduce:animate-none">
          {exchange.steps.some((step) => step.state === 'running')
            ? t('askAi.working')
            : t('askAi.thinking')}
        </p>
      )}

      {exchange.thinking && !live && (
        <details className="my-2 text-xs text-content-secondary">
          <summary className="cursor-pointer">{t('askAi.showReasoning')}</summary>
          <p className="mt-1 whitespace-pre-wrap border-l-2 border-stroke-subtle pl-2">
            {exchange.thinking}
          </p>
        </details>
      )}

      <div ref={body}>
        {segments.map((segment, i) =>
          segment.kind === 'html' ? (
            <div
              key={i}
              className={ANSWER_HTML}
              // render.ts escapes the model's HTML and keeps only safe links.
              dangerouslySetInnerHTML={{ __html: segment.html }}
            />
          ) : segment.kind === 'plan' ? (
            <AskAiPlanCard
              key={`${i}-${segment.handle}`}
              plan={plans[segment.handle]}
              onOpen={onOpenPlan}
            />
          ) : null
        )}
      </div>

      {onReply && replies.length > 0 && (
        <AskAiReplies
          replies={replies}
          question={replyQuestion(exchange.text)}
          onReply={onReply}
          disabled={replyDisabled}
        />
      )}

      {exchange.status === 'stopped' && (
        <p className="text-xs text-content-secondary">{t('askAi.notice.stopped')}</p>
      )}
      {notice && <p className="text-xs text-content-secondary">{t(`askAi.notice.${notice}`)}</p>}

      {!live && exchange.status !== 'asking' && (
        <div className="-mt-1.5 flex items-center gap-0.5 text-xs">
          {exchange.text && (
            <IconButton
              size="sm"
              aria-label={copied ? t('askAi.copied') : t('askAi.copy')}
              title={copied ? t('askAi.copied') : t('askAi.copy')}
              className="h-7 w-7 text-content-tertiary"
              onClick={() => void copy()}
            >
              <svg
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {copied ? (
                  <path d="M3.5 8.5l3 3 6-7" />
                ) : (
                  <>
                    <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" />
                    <path d="M3 10.5V4a1.5 1.5 0 0 1 1.5-1.5H10" />
                  </>
                )}
              </svg>
            </IconButton>
          )}
          {/* Its question asked again could apply the same changes again, or go without its photo. */}
          {last &&
            !exchange.photoGone &&
            (!exchange.applied || exchange.notice === 'appliedRetry') && (
              <Button size="sm" variant="ghost" onClick={onRetry}>
                {t('askAi.retry')}
              </Button>
            )}
          {exchange.traceId && exchange.status === 'done' && (
            <>
              <IconButton
                size="sm"
                aria-label={t('askAi.good')}
                className="h-7 w-7 text-content-tertiary"
                pressed={exchange.feedback === 1}
                onClick={() => onFeedback(1)}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  aria-hidden="true"
                >
                  <path d="M7 10v11H3V10zm2 11h8.6a2 2 0 0 0 2-1.6l1.3-7A2 2 0 0 0 18.9 10H14l.9-4.3A1.6 1.6 0 0 0 13.3 4L9 10z" />
                </svg>
              </IconButton>
              <IconButton
                size="sm"
                aria-label={t('askAi.bad')}
                className="h-7 w-7 text-content-tertiary"
                pressed={exchange.feedback === -1}
                onClick={() => onFeedback(-1)}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  aria-hidden="true"
                >
                  <path d="M17 14V3h4v11zm-2-11H6.4a2 2 0 0 0-2 1.6l-1.3 7A2 2 0 0 0 5.1 14H10l-.9 4.3a1.6 1.6 0 0 0 1.6 1.7L15 14z" />
                </svg>
              </IconButton>
            </>
          )}
        </div>
      )}
    </article>
  );
}
