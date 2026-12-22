import { useEffect, useRef, useState } from 'react';
import { answerReplies, answerSegments, plainAnswer, replyQuestion } from '@/agent/client/render';
import type { ShowMe } from '@/agent/client/render';
import { isLive } from '@/agent/client/session';
import type { Exchange, RequestAnswer } from '@/agent/client/session';
import type { FeedbackDetail, PlanView } from '@/agent/contract';
import { Button, IconButton, cn } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import { modeOf } from '../../utils/askAiMode';
import type { AskAiMode } from '../../utils/askAiMode';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { stepSentence, stepText } from '../../utils/stepText';
import { AskAiCostLine } from '../AskAiCostLine';
import { AskAiDecisionRow } from '../AskAiDecisionRow';
import { AskAiFeedback } from '../AskAiFeedback';
import { AskAiGlyph } from '../AskAiGlyph';
import { AskAiPlanCard } from '../AskAiPlanCard';
import { AskAiReplies } from '../AskAiReplies';
import { AskAiRequestCard } from '../AskAiRequestCard';
import { useAskAiDecisions } from '../../store/askAiDecisions';

export interface AskAiAnswerProps {
  readonly exchange: Exchange;
  readonly last: boolean;
  /** Plans from every turn: a follow-up may show an earlier plan by its handle. */
  readonly plans: Readonly<Record<string, PlanView>>;
  readonly showMe?: ShowMe;
  readonly onShowMe: (label: string) => void;
  readonly onAnswer: (answer: RequestAnswer) => void;
  /** Absent while a new try cannot work, such as while Ask AI rests. */
  readonly onRetry?: () => void;
  /** A thumb, or with a detail: why the thumb went down. Resolves true when the server took it. */
  readonly onFeedback: (value: 1 | -1, detail?: FeedbackDetail) => Promise<boolean>;
  /** The thumbs reach the developer. Without that, a thumb would be a control that does nothing. */
  readonly canRate?: boolean;
  readonly onOpenPlan: (plan: PlanView) => void;
  /** Tag the question with the tool it was asked in, once a chat spans tools. */
  readonly showMode?: boolean;
  /** The tool on screen now, where a change card can apply. */
  readonly toolMode?: AskAiMode;
  /** Sends a tapped reply as the reader's next question; left out while the composer is in use. */
  readonly onReply?: (reply: string) => void;
  readonly replyDisabled?: boolean;
  /** Touch: the small actions keep a 44 px target. */
  readonly touch?: boolean;
}

const TOOL_NAMES: Record<AskAiMode, string> = {
  layout: 'toolSwitcher.layout',
  designer: 'toolSwitcher.binDesigner',
  baseplate: 'toolSwitcher.baseplateGenerator',
};

// The answer is HTML from render.ts, which escapes all raw HTML but <kbd>.
// These classes style what Markdown makes inside it.
const ANSWER_HTML = cn(
  'text-sm leading-relaxed text-content [&>:first-child]:mt-0 [&>:last-child]:mb-0',
  '[&_p]:my-2 [&_ul]:my-2 [&_ol]:my-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_li]:my-0.5',
  '[&_:is(h1,h2)]:mt-4 [&_:is(h1,h2)]:mb-1 [&_:is(h1,h2)]:text-[15px] [&_:is(h1,h2)]:leading-6 [&_:is(h1,h2)]:font-semibold',
  '[&_:is(h3,h4,h5,h6)]:mt-3.5 [&_:is(h3,h4,h5,h6)]:mb-1 [&_:is(h3,h4,h5,h6)]:font-semibold',
  '[&_a]:text-accent [&_a]:underline [&_a]:underline-offset-2',
  '[&_code]:rounded [&_code]:bg-surface-elevated [&_code]:px-1 [&_code]:text-[0.9em] [&_code]:box-decoration-clone',
  '[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-stroke-subtle [&_pre]:bg-surface [&_pre]:py-2.5 [&_pre]:pr-16 [&_pre]:pl-3 [&_pre]:text-xs [&_pre]:leading-5',
  '[&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-[1em]',
  // Cells wrap so that a table fits the dock with no sideways scroll.
  '[&_table]:my-2.5 [&_table]:w-full [&_table]:border-separate [&_table]:border-spacing-0 [&_table]:overflow-hidden [&_table]:rounded-lg [&_table]:border [&_table]:border-stroke-subtle [&_table]:text-xs [&_table]:leading-5',
  '[&_th]:bg-surface [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold [&_th]:text-content-secondary [&_th]:[overflow-wrap:anywhere]',
  '[&_td]:border-t [&_td]:border-stroke-subtle [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:align-top [&_td]:[overflow-wrap:anywhere]',
  '[&_kbd]:rounded [&_kbd]:border [&_kbd]:border-stroke [&_kbd]:px-1 [&_kbd]:font-mono [&_kbd]:text-[0.85em]',
  '[&_.ui-label]:rounded [&_.ui-label]:bg-surface-elevated [&_.ui-label]:px-1 [&_.ui-label]:font-medium [&_.ui-label]:box-decoration-clone',
  // A label that Show me can jump to is a chip, with the host's arrow after it.
  '[&_.ui-label-show]:inline-flex [&_.ui-label-show]:cursor-pointer [&_.ui-label-show]:items-center [&_.ui-label-show]:gap-1 [&_.ui-label-show]:rounded-md [&_.ui-label-show]:border [&_.ui-label-show]:border-stroke [&_.ui-label-show]:bg-surface-elevated [&_.ui-label-show]:py-px [&_.ui-label-show]:pr-1.5 [&_.ui-label-show]:pl-[7px] [&_.ui-label-show]:align-[1px] [&_.ui-label-show]:text-xs [&_.ui-label-show]:leading-[18px] [&_.ui-label-show]:transition-colors [&_.ui-label-show:hover]:border-stroke-strong [&_.ui-label-show_svg]:text-accent',
  '[&_.code-block]:relative [&_.code-block]:my-2.5',
  '[&_.copy-code]:absolute [&_.copy-code]:top-1.5 [&_.copy-code]:right-1.5 [&_.copy-code]:cursor-pointer [&_.copy-code]:rounded-md [&_.copy-code]:border [&_.copy-code]:border-stroke-subtle [&_.copy-code]:bg-surface-elevated [&_.copy-code]:px-1.5 [&_.copy-code]:py-0.5 [&_.copy-code]:text-[11px] [&_.copy-code]:leading-4 [&_.copy-code]:text-content-secondary [&_.copy-code]:transition-colors [&_.copy-code:hover]:text-content'
);

const RETRY_IN_NOTICE: ReadonlySet<string> = new Set([
  'failed',
  'offline',
  'busy',
  'expired',
  'rateLimited',
  'appliedRetry',
]);

const COPIED_MS = 2000;

export function AskAiAnswer({
  exchange,
  last,
  plans,
  showMe,
  onShowMe,
  onAnswer,
  onRetry,
  onFeedback,
  canRate = true,
  onOpenPlan,
  showMode = false,
  toolMode = 'layout',
  onReply,
  replyDisabled = false,
  touch = false,
}: AskAiAnswerProps) {
  const t = useTranslation();
  const [showSteps, setShowSteps] = useState(false);
  const [copied, setCopied] = useState(false);
  const [asksWhy, setAsksWhy] = useState(false);
  const badButton = useRef<HTMLButtonElement>(null);
  const live = isLive(exchange);
  const { request } = exchange;
  // Apply records its row before its result waits for the build, so the row and its Undo take the card's place then.
  const decided = useAskAiDecisions(
    (s) =>
      request?.state === 'sending' &&
      request.calls.some((call) => Object.hasOwn(s.decisions, call.id))
  );
  const card = decided ? null : request;
  const links = showMe ? { showMe, onShowMe } : undefined;
  const waiting = exchange.steps.filter((step) => step.state === 'waiting');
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
  // Its question asked again could apply the same changes again, or go without its photo.
  const canRetry =
    last &&
    onRetry !== undefined &&
    !exchange.photoGone &&
    (!exchange.applied || exchange.notice === 'appliedRetry');
  const retryInNotice = canRetry && notice !== null && RETRY_IN_NOTICE.has(notice);
  const action = cn('h-7 w-7 text-content-tertiary', COARSE_TARGET);
  const copyLabel = t('askAi.copy');
  const copiedLabel = t('askAi.copied');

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
        void navigator.clipboard
          .writeText(code)
          .then(() => {
            copyCode.textContent = copiedLabel;
            window.setTimeout(() => {
              copyCode.textContent = copyLabel;
            }, COPIED_MS);
          })
          .catch(() => undefined);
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
  }, [onShowMe, copyLabel, copiedLabel]);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(plainAnswer(exchange.text));
      setCopied(true);
      window.setTimeout(() => setCopied(false), COPIED_MS);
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

      {card && (
        <AskAiRequestCard
          request={card}
          onAnswer={onAnswer}
          toolMode={toolMode}
          loadingText={waiting.length === 1 ? stepText(waiting[0], t) : undefined}
          links={links}
        />
      )}
      {/* While a card asks, it is the live answer; the row it leaves comes after. */}
      {!card &&
        exchange.steps
          .filter((step) => step.kind === 'change')
          .map((step) => (
            <AskAiDecisionRow
              key={step.id}
              callId={step.id}
              toolMode={toolMode}
              links={links}
              stored={
                step.decided && { decided: step.decided, summary: step.label, rename: step.rename }
              }
            />
          ))}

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
      {notice && (
        <div
          data-notice={notice}
          className="flex items-start gap-2.5 rounded-lg border border-stroke-subtle bg-surface px-3 py-2.5 text-xs leading-5 text-content-secondary"
        >
          <AskAiGlyph
            paths={['M8 2.6l5.9 10.3H2.1z', 'M8 6.7v2.8', 'M8 11.4v.1']}
            className="mt-[3px] h-3.5 w-3.5 flex-none stroke-[1.5] text-warning"
          />
          <p className="min-w-0 flex-1">{t(`askAi.notice.${notice}`)}</p>
          {retryInNotice && (
            <Button
              size="sm"
              variant="secondary"
              touchTarget={touch}
              className={cn('h-7 flex-none px-2.5', COARSE_TARGET)}
              onClick={onRetry}
            >
              {t('askAi.retry')}
            </Button>
          )}
        </div>
      )}

      {!live && exchange.status !== 'asking' && (
        <div className="-mt-1.5 -ml-1.5 flex items-center gap-0.5 text-xs empty:hidden">
          {exchange.text && (
            <IconButton
              size="sm"
              touchTarget={touch}
              aria-label={copied ? t('askAi.copied') : t('askAi.copy')}
              title={copied ? t('askAi.copied') : t('askAi.copy')}
              className={action}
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
          {canRetry && !retryInNotice && (
            <IconButton
              size="sm"
              touchTarget={touch}
              aria-label={t('askAi.retry')}
              title={t('askAi.retry')}
              className={action}
              onClick={onRetry}
            >
              <AskAiGlyph
                paths={['M13 8a5 5 0 1 1-1.6-3.7', 'M13.2 2.6v2.9h-2.9']}
                className="h-3.5 w-3.5 stroke-[1.5]"
              />
            </IconButton>
          )}
          {canRate && exchange.traceId && exchange.status === 'done' && (
            <>
              <IconButton
                size="sm"
                touchTarget={touch}
                aria-label={t('askAi.good')}
                title={t('askAi.good')}
                className={action}
                pressed={exchange.feedback === 1}
                onClick={() => {
                  void onFeedback(1);
                  setAsksWhy(false);
                }}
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
                ref={badButton}
                size="sm"
                touchTarget={touch}
                aria-label={t('askAi.bad')}
                title={t('askAi.bad')}
                className={action}
                pressed={exchange.feedback === -1}
                onClick={() => {
                  void onFeedback(-1);
                  setAsksWhy(true);
                }}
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
      {asksWhy && canRate && exchange.feedback === -1 && (
        <AskAiFeedback
          touch={touch}
          onSend={(detail) => onFeedback(-1, detail)}
          onClose={() => {
            setAsksWhy(false);
            badButton.current?.focus();
          }}
        />
      )}
      <AskAiCostLine exchange={exchange} />
    </article>
  );
}
