import { AI_TRACE_CREDITS } from '../../modelTrace';
import { useEffect, useId, useMemo, useState } from 'react';
import { Button, SegmentedControl, Spinner, cn } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import type { TraceRest } from '../../serverTraceConsent';
import type { OfferAnswer, SharpenStage, SharpenState } from '../../useServerSharpen';

interface ServerTraceStatusProps {
  readonly state: SharpenState;
  /** The trace on the photo is the server's, edited or not, rather than the device's. */
  readonly onServer: boolean;
  /** The other side's trace is there to switch to: false when the server's is the only one. */
  readonly canSwitch?: boolean;
  /** Puts the other side's trace on the photo. */
  readonly onSwitch?: () => void;
  /** How many more tools the server found than the device; null when there is nothing to compare. */
  readonly gained?: number | null;
  /** The reader's answer to the offer. */
  readonly onOffer?: (answer: OfferAnswer) => void;
  /** Stops the server run and keeps the device's trace. */
  readonly onKeep?: () => void;
  /** Sends the photo again after the server failed. */
  readonly onRetry?: () => void;
  /**
   * Brings the server back for a photo the reader let it go for. `credits`: the price that the
   * button named, for an AI trace past the free ones.
   */
  readonly onAsk?: (credits?: number) => void;
  readonly className?: string;
}

const STEP_OF: Partial<Record<SharpenStage, number>> = {
  sending: 0,
  starting: 0,
  finding: 1,
  found: 2,
  tracing: 2,
};

const STEP_KEYS = [
  'scan.serverTrace.step.send',
  'scan.serverTrace.step.find',
  'scan.serverTrace.step.trace',
] as const;

/** A GPU that starts from its snapshot answers well within this; past it, the line says so. */
const USUAL_START_S = 30;

/** Whole seconds since `since`, ticking while it is set; 0 until the first tick. */
function useSecondsSince(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
}

const BAND = 'flex w-full flex-col gap-2 border-t border-stroke-subtle px-4 py-3 text-sm';

/**
 * The line for a rest. `TRACE_PAUSED_UNTIL` names a UTC day, so a pause's date
 * shows in UTC: in local time, a pause until January 1 reads December 31 in
 * the Americas. The daily cap opens at a UTC midnight, which is a time of this
 * day for many makers.
 */
// The AI trace leads with this photo alone.
const MODEL_ANSWERS = ['once', 'always'] as const;
const GPU_ANSWERS = ['always', 'once'] as const;
// A yes to a price is for one photo: a standing yes is about where photos go, not about credits.
const PAID_ANSWERS = ['once'] as const;

function restText(
  rest: TraceRest | null,
  noTool: boolean,
  locale: string,
  t: ReturnType<typeof useTranslation>,
  model: boolean
): string {
  if (model) {
    if (rest?.reason !== 'own' && rest?.reason !== 'full')
      return t('scan.aiTrace.rest.unavailable');
    const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(rest.until);
    return t(rest.reason === 'own' ? 'scan.aiTrace.rest.own' : 'scan.aiTrace.rest.full', { time });
  }
  if (rest?.reason === 'paused') {
    const date = new Intl.DateTimeFormat(locale, {
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(rest.until);
    return t(noTool ? 'scan.serverTrace.rest.pausedNoTool' : 'scan.serverTrace.rest.paused', {
      date,
    });
  }
  if (rest?.reason === 'full') {
    const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(rest.until);
    return t(noTool ? 'scan.serverTrace.rest.fullNoTool' : 'scan.serverTrace.rest.full', { time });
  }
  return t(
    noTool ? 'scan.serverTrace.rest.unavailableNoTool' : 'scan.serverTrace.rest.unavailable'
  );
}

/**
 * The server trace's band beside the photo, as wide as its column: the offer,
 * the server's own steps as they come, then whose trace shows, with a switch
 * to the other side.
 */
export function ServerTraceStatus({
  state,
  onServer,
  canSwitch = false,
  onSwitch,
  gained = null,
  onOffer,
  onKeep,
  onRetry,
  onAsk,
  className,
}: ServerTraceStatusProps) {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const seconds = useSecondsSince(state.stage === 'starting' ? state.waitingSince : null);
  const count = state.boxes.length;
  const step = STEP_OF[state.stage];
  const { model } = state;

  const modelText = ((): string | null => {
    switch (state.stage) {
      case 'offer':
        return t(state.noTool ? 'scan.aiTrace.offer.titleNoTool' : 'scan.aiTrace.offer.title');
      case 'done':
        return t(onServer ? 'scan.aiTrace.status.done' : 'scan.serverTrace.status.device');
      case 'device':
        return t(state.noTool ? 'scan.aiTrace.status.noneNoTool' : 'scan.aiTrace.status.none');
      case 'busy':
        return t(state.noTool ? 'scan.aiTrace.status.busyNoTool' : 'scan.aiTrace.status.busy');
      case 'resting':
        return restText(state.rest, state.noTool, locale, t, true);
      case 'off':
        return null;
      default:
        return t('scan.aiTrace.status.working', { seconds });
    }
  })();

  const text = ((): string | null => {
    if (model) return modelText;
    switch (state.stage) {
      case 'offer':
        return t(state.noTool ? 'scan.serverTrace.ask.titleNoTool' : 'scan.serverTrace.ask.title');
      case 'sending':
        return t('scan.serverTrace.status.sending', { percent: state.percent });
      case 'starting':
        return t('scan.serverTrace.status.starting', { seconds });
      case 'finding':
        return t('scan.serverTrace.status.finding');
      case 'found':
        return t('scan.serverTrace.status.found', { count });
      case 'tracing':
        // Past the last box, the count holds until the result comes.
        return t('scan.serverTrace.status.tracing', {
          index: Math.min(state.tracing + 1, count),
          count,
        });
      case 'done':
        return t(onServer ? 'scan.serverTrace.status.done' : 'scan.serverTrace.status.device');
      case 'device':
        return t('scan.serverTrace.status.device');
      case 'busy':
        return t(
          state.noTool ? 'scan.serverTrace.status.busyNoTool' : 'scan.serverTrace.status.busy'
        );
      case 'resting':
        return restText(state.rest, state.noTool, locale, t, false);
      case 'off':
        return null;
    }
  })();

  // The half minute is how long a GPU takes to start. The model has no usual time yet.
  const hint =
    state.stage !== 'starting' || (model && seconds < USUAL_START_S)
      ? null
      : t(
          seconds < USUAL_START_S ? 'scan.serverTrace.status.usual' : 'scan.serverTrace.status.slow'
        );

  const change =
    state.stage === 'done' && onServer && gained
      ? t(gained > 0 ? 'scan.serverTrace.change.more' : 'scan.serverTrace.change.fewer', {
          count: Math.abs(gained),
        })
      : null;

  const pay = model && state.stage === 'resting' ? (state.rest?.pay ?? null) : null;
  const payText = !pay
    ? null
    : pay.left >= AI_TRACE_CREDITS
      ? t('scan.aiTrace.pay.left', { count: pay.left })
      : pay.onSale
        ? t('scan.aiTrace.pay.buy')
        : null;
  const payId = useId();

  // A screen reader hears each step once, the wait turning slow and the tool count, not every tick of the counters.
  const announced = useMemo(
    () => [text, hint, change, payText].filter(Boolean).join(' · '),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- see the note above
    [state.stage, onServer, hint, change, payText, t]
  );

  if (text === null) {
    if (!state.askable || !onAsk) return null;
    return (
      <div className={cn(BAND, 'bg-surface', className)} data-stage="ask">
        {model && state.noTool && (
          <span className="font-medium text-content">{t('scan.aiTrace.askNoTool')}</span>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button
            type="button"
            size={model ? 'md' : 'sm'}
            variant={model && state.noTool ? 'primary' : 'secondary'}
            onClick={() => onAsk()}
          >
            <SparkIcon className={model && state.noTool ? 'text-current' : undefined} />
            {t(model ? 'scan.aiTrace.ask' : 'scan.serverTrace.askAgain')}
          </Button>
          {model && (
            <span className="text-xs text-content-secondary">{t('scan.aiTrace.askHint')}</span>
          )}
        </div>
      </div>
    );
  }

  if (state.stage === 'offer') {
    const priced = model && state.price > 0;
    return (
      <div
        role="group"
        aria-label={text}
        className={cn(BAND, 'bg-accent-muted motion-safe:animate-fade-in', className)}
        data-stage="offer"
      >
        <span className="flex items-center gap-1.5 text-base font-semibold text-content">
          <SparkIcon />
          {text}
        </span>
        <p className="max-w-3xl text-content">
          {t(model ? 'scan.aiTrace.offer.benefit' : 'scan.serverTrace.ask.benefit')}
        </p>
        <p className="max-w-3xl text-xs text-content-secondary">
          {priced
            ? t('scan.aiTrace.offer.bodyPaid', { count: state.price })
            : t(model ? 'scan.aiTrace.offer.body' : 'scan.serverTrace.ask.body')}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(priced ? PAID_ANSWERS : model ? MODEL_ANSWERS : GPU_ANSWERS).map((answer, index) => (
            <Button
              key={answer}
              type="button"
              size="md"
              variant={index === 0 ? 'primary' : 'secondary'}
              onClick={() => onOffer?.(answer)}
            >
              {priced
                ? t('scan.aiTrace.pay.ask', { count: state.price })
                : t(
                    model
                      ? answer === 'once'
                        ? 'scan.aiTrace.offer.once'
                        : 'scan.aiTrace.offer.always'
                      : answer === 'once'
                        ? 'scan.serverTrace.ask.once'
                        : 'scan.serverTrace.ask.always'
                  )}
            </Button>
          ))}
          <Button type="button" size="md" variant="ghost" onClick={() => onOffer?.('no')}>
            {t('scan.serverTrace.ask.notNow')}
          </Button>
        </div>
      </div>
    );
  }

  const failed = state.stage === 'busy';
  const resting = state.stage === 'resting';

  return (
    <div
      className={cn(
        BAND,
        failed ? 'border-warning bg-warning-muted' : 'bg-surface',
        'motion-safe:animate-fade-in',
        className
      )}
      data-stage={state.stage}
    >
      {step !== undefined && !model && (
        <ol aria-hidden className="flex gap-1.5">
          {STEP_KEYS.map((key, index) => (
            <li
              key={key}
              data-step={index < step ? 'done' : index === step ? 'current' : 'next'}
              className={cn(
                'flex-1 border-t-2 pt-1 text-xs',
                index < step && 'border-accent text-content-secondary',
                index === step && 'border-accent font-medium text-content',
                index > step && 'border-stroke-subtle text-content-secondary'
              )}
            >
              {t(key)}
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          className={cn(
            'flex flex-1 flex-wrap items-center gap-x-2 gap-y-0.5',
            // Wide enough that the button beside it wraps under it on a phone, and not the text.
            model && step !== undefined ? 'min-w-[17rem]' : 'min-w-[12rem]'
          )}
        >
          {step !== undefined && <Spinner size="sm" label="" aria-hidden />}
          {state.stage === 'done' && onServer && <CheckIcon />}
          <span
            aria-hidden
            className={cn(
              'tabular-nums',
              failed ? 'text-warning' : resting ? 'text-content-secondary' : 'font-medium'
            )}
          >
            {text}
          </span>
          {(hint ?? change) && (
            <span
              aria-hidden
              className={cn(
                'text-content-secondary',
                model && step !== undefined && 'w-full pl-6 text-xs'
              )}
            >
              {model && step !== undefined ? hint : `· ${hint ?? change ?? ''}`}
            </span>
          )}
          <span className="sr-only" aria-live="polite">
            {announced}
          </span>
        </span>
        {step !== undefined && !state.noTool && onKeep && (
          <Button type="button" size="sm" variant="ghost" onClick={onKeep}>
            {t('scan.serverTrace.keep')}
          </Button>
        )}
        {pay && pay.left >= AI_TRACE_CREDITS && onAsk && (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Button
              type="button"
              size="md"
              variant={state.noTool ? 'primary' : 'secondary'}
              aria-describedby={payId}
              onClick={() => onAsk(AI_TRACE_CREDITS)}
            >
              <SparkIcon className={state.noTool ? 'text-current' : undefined} />
              {t('scan.aiTrace.pay.ask', { count: AI_TRACE_CREDITS })}
            </Button>
            <span id={payId} className="text-xs text-content-secondary">
              {payText}
            </span>
          </span>
        )}
        {pay && pay.left < AI_TRACE_CREDITS && payText && (
          <span className="w-full text-xs text-content-secondary">{payText}</span>
        )}
        {(failed || (resting && state.rest?.reason === 'unavailable')) && onRetry && (
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            {t('error.tryAgain')}
          </Button>
        )}
        {state.stage === 'done' && canSwitch && onSwitch && (
          <span className="flex shrink-0 items-center gap-2">
            <span aria-hidden className="text-xs text-content-secondary">
              {t('scan.serverTrace.side.label')}
            </span>
            <SegmentedControl
              size="sm"
              value={onServer ? 'server' : 'device'}
              onChange={(side) => {
                if (side !== (onServer ? 'server' : 'device')) onSwitch();
              }}
              options={[
                { value: 'device', label: t('scan.serverTrace.side.device') },
                {
                  value: 'server',
                  label: t(model ? 'scan.aiTrace.side.ai' : 'scan.serverTrace.side.server'),
                },
              ]}
              aria-label={t('scan.serverTrace.side.label')}
            />
          </span>
        )}
      </div>
    </div>
  );
}

function SparkIcon({ className = 'text-accent' }: { readonly className?: string }) {
  return (
    <svg
      aria-hidden
      className={cn('h-4 w-4 shrink-0', className)}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden
      className="h-4 w-4 shrink-0 text-success"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}
