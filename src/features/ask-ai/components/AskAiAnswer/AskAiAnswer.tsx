import { useRef, useState } from 'react';
import { answerReplies, plainAnswer, replyQuestion } from '@/agent/client/render';
import type { ShowMe } from '@/agent/client/render';
import { isLive } from '@/agent/client/session';
import type { Exchange, RequestAnswer } from '@/agent/client/session';
import type { FeedbackDetail, PlanView } from '@/agent/contract';
import { Button, IconButton, cn } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import { modeOf } from '../../utils/askAiMode';
import type { AskAiMode } from '../../utils/askAiMode';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { restTime } from '@/shared/utils/restTime';
import { stepSentence, stepText } from '../../utils/stepText';
import type { Support } from '../../hooks/useSupport';
import { AskAiAnswerBody } from '../AskAiAnswerBody';
import { AskAiCostLine } from '../AskAiCostLine';
import { AskAiDecisionRow } from '../AskAiDecisionRow';
import { AskAiCreditsBack } from '../AskAiCreditsBack';
import { AskAiFeedback } from '../AskAiFeedback';
import { AskAiGlyph } from '../AskAiGlyph';
import { AskAiPassedChange } from '../AskAiPassedChange';
import { AskAiReplies } from '../AskAiReplies';
import { AskAiRequestCard } from '../AskAiRequestCard';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import type { Decision } from '../../store/askAiDecisions';
import { quickStoodIn } from '../../utils/effort';
import { loweredText } from '../../utils/effortText';

export interface AskAiAnswerProps {
  readonly exchange: Exchange;
  readonly last: boolean;
  /** Plans from every turn: a follow-up may show an earlier plan by its handle. */
  readonly plans: Readonly<Record<string, PlanView>>;
  readonly showMe?: ShowMe;
  readonly onShowMe: (label: string) => void;
  readonly onAnswer: (answer: RequestAnswer) => void;
  /** Brings back the card of a change that a new question passed. */
  readonly onReview?: () => void;
  /** An answer runs, or another card waits. */
  readonly reviewDisabled?: boolean;
  /** Absent while a new try cannot work, such as while Ask AI rests. */
  readonly onRetry?: () => void;
  /** The way to go on after a refusal that Supporter time ends. */
  readonly support?: Support | null;
  /** Asks the question of a Quick answer again on Standard. Absent while Standard takes none. */
  readonly onMoreEffort?: () => void;
  /** Opens the Effort menu, which explains the levels. */
  readonly onShowEffort?: () => void;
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

const RETRY_IN_NOTICE: ReadonlySet<string> = new Set([
  'failed',
  'serverFailed',
  'offline',
  'busy',
  'expired',
  'rateLimited',
  'appliedRetry',
  'supportersOnly',
  'allowanceUsed',
  'allowanceOver',
]);

/** Supporter time ends these. */
const NEEDS_TIME: ReadonlySet<string | null> = new Set([
  'supportersOnly',
  'allowanceUsed',
  'allowanceOver',
]);

/** After these, the changes that applied stay, and Retry goes on without them. */
const GOES_ON: ReadonlySet<string | null> = new Set(['appliedRetry', 'allowanceUsed']);

/** Standard took these over without the reader. After a failure of the small model there is nothing to explain. */
const NEEDED_MORE: ReadonlySet<string | undefined> = new Set(['refused', 'cutouts', 'declined']);

const COPIED_MS = 2000;

const QUIET = 'h-auto min-h-7 px-1.5 py-0.5 text-xs font-normal text-content-tertiary';

export function AskAiAnswer({
  exchange,
  last,
  plans,
  showMe,
  onShowMe,
  onAnswer,
  onReview,
  reviewDisabled = false,
  onRetry,
  support = null,
  onMoreEffort,
  onShowEffort,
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
  // A failed send leaves a row, and the passed change that brings it back says the same.
  const passedId = exchange.passed?.call.id;
  const failedId = useAskAiDecisions((s) =>
    passedId !== undefined &&
    (s.decisions[passedId] as Decision | undefined)?.outcome === 'declined'
      ? passedId
      : undefined
  );
  // Apply records its row before its result waits for the build, so the row and its Undo take the card's place then.
  const decided = useAskAiDecisions(
    (s) =>
      request?.state === 'sending' &&
      request.calls.some((call) => call.id !== failedId && Object.hasOwn(s.decisions, call.id))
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
  const onlyReported = exchange.reported === true && exchange.appliedHere !== true;
  const noticeText =
    onlyReported && notice === 'appliedRetry'
      ? t('askAi.report.answerRetry')
      : onlyReported && notice === 'appliedNoAnswer'
        ? t('askAi.report.answerLost')
        : notice && t(`askAi.notice.${notice}`);
  const body = { live, siteLinksOnly: exchange.personal, plans, showMe, onShowMe, onOpenPlan };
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
    !exchange.local &&
    (!exchange.applied || GOES_ON.has(exchange.notice));
  const offered = last && NEEDS_TIME.has(notice) ? support : null;
  const retryInNotice = canRetry && notice !== null && RETRY_IN_NOTICE.has(notice);
  const { level } = exchange;
  const canTryMore =
    canRetry && level?.on === 'quick' && exchange.status === 'done' && exchange.text !== '';
  const action = cn('h-7 w-7 text-content-tertiary', COARSE_TARGET);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(
        plainAnswer([exchange.lead, exchange.text].filter(Boolean).join('\n\n'))
      );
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
            draggable={false}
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

      {exchange.lead && <AskAiAnswerBody {...body} text={exchange.lead} />}
      {card && (
        <AskAiRequestCard
          request={card}
          onAnswer={onAnswer}
          toolMode={toolMode}
          coversTool={touch}
          loadingText={waiting.length === 1 ? stepText(waiting[0], t) : undefined}
          links={links}
        />
      )}
      {/* While a card asks, it is the live answer; the row it leaves comes after. */}
      {!card &&
        exchange.steps
          .filter((step) => step.kind === 'change' && step.id !== failedId)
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

      {exchange.passed && request === null && onReview && (
        <AskAiPassedChange
          change={exchange.passed}
          toolMode={toolMode}
          onReview={onReview}
          disabled={reviewDisabled}
          touch={touch}
        />
      )}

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

      <AskAiAnswerBody {...body} text={exchange.text} />

      {onReply && replies.length > 0 && (
        <AskAiReplies
          replies={replies}
          question={replyQuestion(exchange.text)}
          onReply={onReply}
          disabled={replyDisabled}
        />
      )}

      {exchange.status === 'stopped' && exchange.passed === undefined && (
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
          <div className="min-w-0 flex-1 space-y-2">
            <p>
              {noticeText}
              {exchange.moreAt !== undefined &&
                ` ${t('supporter.more', { time: restTime(locale, exchange.moreAt) })}`}
            </p>
            {offered !== null && (
              <Button
                size="sm"
                variant={retryInNotice ? 'secondary' : 'primary'}
                touchTarget={touch}
                className={cn('h-7 px-2.5', COARSE_TARGET)}
                onClick={() => offered.open(notice === 'supportersOnly' ? 'deep' : 'question')}
              >
                {offered.label}
              </Button>
            )}
          </div>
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

      {!live && quickStoodIn(exchange) && (
        <p className="text-xs text-content-secondary">{t('askAi.free.stoodIn')}</p>
      )}
      {!live && level?.lowered?.from === 'deep' && (
        <p className="text-xs text-content-secondary">{loweredText(level, t, locale)}</p>
      )}
      {onShowEffort && !live && NEEDED_MORE.has(level?.stepUp) && (
        <Button
          size="sm"
          variant="ghost"
          touchTarget={touch}
          className={cn(QUIET, '-ml-1.5 self-start')}
          onClick={onShowEffort}
        >
          {t('askAi.effort.needed')}
        </Button>
      )}
      {!live && exchange.status !== 'asking' && (
        <div className="-mt-1.5 -ml-1.5 flex flex-wrap items-center gap-0.5 text-xs empty:hidden">
          {(exchange.lead || exchange.text) && (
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
          {(canRate || exchange.paid) && exchange.traceId && exchange.status === 'done' && (
            <>
              {canRate && (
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
              )}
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
          {onMoreEffort && canTryMore && (
            <Button
              size="sm"
              variant="ghost"
              touchTarget={touch}
              className={cn(QUIET, COARSE_TARGET, 'whitespace-nowrap')}
              onClick={onMoreEffort}
            >
              {t('askAi.effort.more')}
            </Button>
          )}
        </div>
      )}
      {exchange.feedback === -1 && exchange.creditsBack !== undefined && (
        <AskAiCreditsBack credits={exchange.creditsBack} />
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
