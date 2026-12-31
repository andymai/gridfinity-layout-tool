import { AI_TRACE_CREDITS } from '../../modelTrace';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';
import { Button, SegmentedControl, Spinner, cn } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { supporterUntil, useSupporterNow, useTraceCounts } from '@/shared/supporter';
import { useSupporterSheet } from '@/shared/supporter/useSupporterSheet';
import { restTime } from '@/shared/utils/restTime';
import { useTraceHint } from '../../useTraceHint';
import { useServerTrace } from '../../serverTraceConsent';
import type { TraceRest } from '../../serverTraceConsent';
import type { OfferAnswer, SharpenState } from '../../useServerSharpen';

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
  /** Sends the photo with no offer, once the maker's Supporter time is here. */
  readonly onSend?: () => void;
  readonly className?: string;
}

interface TraceBandProps extends Omit<ServerTraceStatusProps, 'onSend'> {
  /** Opens the Supporter sheet. Absent while Supporter time would not help. */
  readonly onSupport?: () => void;
  readonly supportLabel: string;
  /** One element in every stage, so that it can keep the focus from one to the next. */
  readonly bandRef: Ref<HTMLDivElement>;
}

/** Past this long, the line says that the trace takes longer than usual. */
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

const BAND =
  'outline-none flex w-full flex-col gap-2 border-t border-stroke-subtle px-4 py-3 text-sm';

// The AI trace leads with this photo alone.
const MODEL_ANSWERS = ['once', 'always'] as const;
// A yes to a price is for one photo: a standing yes is about where photos go, not about credits.
const PAID_ANSWERS = ['once'] as const;

function restText(
  rest: TraceRest | null,
  supporter: boolean,
  locale: string,
  t: ReturnType<typeof useTranslation>
): string {
  if (rest?.reason !== 'own' && rest?.reason !== 'full') return t('scan.aiTrace.rest.unavailable');
  const time = restTime(locale, rest.until);
  if (supporter && rest.reason === 'own') {
    return `${t('supporter.usedUp')} ${t('supporter.more', { time })}`;
  }
  return t(rest.reason === 'own' ? 'scan.aiTrace.rest.own' : 'scan.aiTrace.rest.full', { time });
}

/** Whether a rest is one that Supporter time ends. A credit that the account still holds ends it too. */
const payable = ({ stage, rest }: SharpenState): boolean =>
  stage === 'resting' &&
  (rest?.reason === 'own' || rest?.reason === 'full') &&
  rest.all !== true &&
  (rest.pay?.left ?? 0) < AI_TRACE_CREDITS;

/** The server trace's band beside the photo, and the Supporter sheet when the free traces are used. */
export function ServerTraceStatus({ onSend, ...shown }: ServerTraceStatusProps) {
  const t = useTranslation();
  const band = useRef<HTMLDivElement>(null);
  const { sheet, open, label } = useSupporterSheet('designer', () => band.current);
  const { sold, covered } = useSupporterNow('traces');
  const everyPhoto = useServerTrace((s) => s.answer === 'allowed');
  const { state } = shown;
  const helps = onSend !== undefined && sold && !covered && payable(state);
  // The trace after a payment starts with no click, so its refusal opens nothing.
  const [paid, setPaid] = useState(false);
  const support = (): void =>
    open({
      from: 'trace',
      waits: 'trace',
      about: everyPhoto ? undefined : t('scan.aiTrace.offer.privacy'),
      onSupporter: () => {
        setPaid(true);
        onSend?.();
      },
    });

  const [sent, setSent] = useState(false);
  if (sent !== (state.stage === 'starting')) {
    setSent(!sent);
    if (sent) {
      setPaid(false);
      // The maker clicked for this trace, so the way to it opens with no other click.
      if (helps && !paid) support();
    }
  }

  return (
    <>
      <TraceBand
        {...shown}
        bandRef={band}
        onSupport={helps ? support : undefined}
        supportLabel={label}
      />
      {sheet}
    </>
  );
}

/**
 * The band, as wide as its column: the offer, the server's own steps as they
 * come, then whose trace shows, with a switch to the other side.
 */
function TraceBand({
  state,
  onServer,
  canSwitch = false,
  onSwitch,
  gained = null,
  onOffer,
  onKeep,
  onRetry,
  onAsk,
  onSupport,
  supportLabel,
  bandRef,
  className,
}: TraceBandProps) {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const seconds = useSecondsSince(state.stage === 'starting' ? state.waitingSince : null);
  const working = state.stage === 'starting';
  const { until } = useSupporterNow('traces');
  const counts = useTraceCounts();
  const left = useTraceHint();

  const modelText = ((): string | null => {
    switch (state.stage) {
      case 'offer':
        return t(state.noTool ? 'scan.aiTrace.offer.titleNoTool' : 'scan.aiTrace.offer.title');
      case 'done':
        return t(onServer ? 'scan.aiTrace.status.done' : 'scan.serverTrace.status.device');
      case 'device':
        return t(state.noTool ? 'scan.aiTrace.status.noneNoTool' : 'scan.aiTrace.status.none');
      case 'busy':
        if (!navigator.onLine) return t('scan.aiTrace.status.offline');
        return t(state.noTool ? 'scan.aiTrace.status.busyNoTool' : 'scan.aiTrace.status.busy');
      case 'resting':
        return restText(state.rest, until !== null, locale, t);
      case 'off':
        return null;
      default:
        return t('scan.aiTrace.status.working', { seconds });
    }
  })();

  const text = modelText;

  const hint = working && seconds >= USUAL_START_S ? t('scan.serverTrace.status.slow') : null;
  const ends = working && until !== null ? supporterUntil(t, locale, until) : null;

  const change =
    state.stage === 'done' && onServer && gained
      ? t(gained > 0 ? 'scan.serverTrace.change.more' : 'scan.serverTrace.change.fewer', {
          count: Math.abs(gained),
        })
      : null;

  const pay = state.stage === 'resting' ? (state.rest?.pay ?? null) : null;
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
      <div ref={bandRef} className={cn(BAND, 'bg-surface', className)} data-stage="ask">
        {state.noTool && (
          <span className="font-medium text-content">{t('scan.aiTrace.askNoTool')}</span>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button
            type="button"
            size="md"
            variant={state.noTool ? 'primary' : 'secondary'}
            onClick={() => onAsk()}
          >
            <SparkIcon className={state.noTool ? 'text-current' : undefined} />
            {t('scan.aiTrace.ask')}
          </Button>
          {left.text !== null && (
            <span data-hint className="text-xs text-content-secondary">
              {left.text}
            </span>
          )}
        </div>
      </div>
    );
  }

  if (state.stage === 'offer') {
    const priced = state.price > 0;
    return (
      <div
        ref={bandRef}
        role="group"
        aria-label={text}
        className={cn(BAND, 'bg-accent-muted motion-safe:animate-fade-in', className)}
        data-stage="offer"
      >
        <span className="flex items-center gap-1.5 text-base font-semibold text-content">
          <SparkIcon />
          {text}
        </span>
        <p className="max-w-3xl text-content">{t('scan.aiTrace.offer.benefit')}</p>
        <p className="max-w-3xl text-xs text-content-secondary">
          {priced
            ? t('scan.aiTrace.offer.bodyPaid', { count: state.price })
            : counts
              ? [t('scan.aiTrace.offer.privacy'), left.inOffer].filter(Boolean).join(' ')
              : t('scan.aiTrace.offer.body')}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(priced ? PAID_ANSWERS : MODEL_ANSWERS).map((answer, index) => (
            <Button
              key={answer}
              type="button"
              size="md"
              variant={index === 0 ? 'primary' : 'secondary'}
              onClick={() => onOffer?.(answer)}
            >
              {priced
                ? t('scan.aiTrace.pay.ask', { count: state.price })
                : t(answer === 'once' ? 'scan.aiTrace.offer.once' : 'scan.aiTrace.offer.always')}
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
      ref={bandRef}
      className={cn(
        BAND,
        failed ? 'border-warning bg-warning-muted' : 'bg-surface',
        'motion-safe:animate-fade-in',
        className
      )}
      data-stage={state.stage}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          className={cn(
            'flex flex-1 flex-wrap items-center gap-x-2 gap-y-0.5',
            // Wide enough that the button beside it wraps under it on a phone, and not the text.
            working ? 'min-w-[17rem]' : 'min-w-[12rem]'
          )}
        >
          {working && <Spinner size="sm" label="" aria-hidden />}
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
          {(hint ?? ends ?? change) && (
            <span
              aria-hidden
              className={cn('text-content-secondary', working && 'w-full pl-6 text-xs')}
            >
              {working ? (hint ?? ends) : `· ${change ?? ''}`}
            </span>
          )}
          <span className="sr-only" aria-live="polite">
            {announced}
          </span>
        </span>
        {working && !state.noTool && onKeep && (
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
        {onSupport && (
          <Button
            type="button"
            size="md"
            className="pointer-coarse:min-h-[44px]"
            variant={state.noTool ? 'primary' : 'secondary'}
            onClick={onSupport}
          >
            {supportLabel}
          </Button>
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
                  label: t('scan.aiTrace.side.ai'),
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
