import { useEffect, useMemo, useState } from 'react';
import { Button, SegmentedControl, Spinner, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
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
  readonly className?: string;
}

const WORKING = new Set(['sending', 'starting', 'finding', 'found', 'tracing']);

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

/**
 * The server trace's step, in a line over the photo: real progress from the
 * server's own events, then whose trace shows, with a switch to the other side.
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
  className,
}: ServerTraceStatusProps) {
  const t = useTranslation();
  const seconds = useSecondsSince(state.stage === 'starting' ? state.waitingSince : null);
  const count = state.boxes.length;

  const text = ((): string | null => {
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
        if (!onServer) return t('scan.serverTrace.status.device');
        return gained
          ? `${t('scan.serverTrace.status.done')} · ${t(
              gained > 0 ? 'scan.serverTrace.change.more' : 'scan.serverTrace.change.fewer',
              { count: Math.abs(gained) }
            )}`
          : t('scan.serverTrace.status.done');
      case 'device':
        return t('scan.serverTrace.status.device');
      case 'busy':
        return t(
          state.noTool ? 'scan.serverTrace.status.busyNoTool' : 'scan.serverTrace.status.busy'
        );
      case 'off':
        return null;
    }
  })();

  const hint =
    state.stage === 'starting'
      ? t(
          seconds < USUAL_START_S ? 'scan.serverTrace.status.usual' : 'scan.serverTrace.status.slow'
        )
      : null;

  // A screen reader hears each step once, the wait turning slow and the tool count, not every tick of the counters.
  const announced = useMemo(
    () => (hint ? `${text} · ${hint}` : text),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- see the note above
    [state.stage, onServer, hint, gained, t]
  );

  if (text === null) return null;

  if (state.stage === 'offer') {
    return (
      <div
        role="group"
        aria-label={text}
        className={cn(
          'pointer-events-auto flex max-w-[min(28rem,calc(100%-1rem))] flex-col gap-2 rounded-2xl',
          'border border-stroke-subtle bg-surface/95 px-3 py-2.5 text-xs text-content shadow-sm backdrop-blur',
          'motion-safe:animate-fade-in',
          className
        )}
        data-stage="offer"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <SparkIcon />
          {text}
        </span>
        <p className="text-content-secondary">{t('scan.serverTrace.ask.body')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="primary" onClick={() => onOffer?.('always')}>
            {t('scan.serverTrace.ask.always')}
          </Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => onOffer?.('once')}>
            {t('scan.serverTrace.ask.once')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => onOffer?.('no')}>
            {t('scan.serverTrace.ask.notNow')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'pointer-events-auto flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-2 rounded-2xl',
        'border border-stroke-subtle',
        'bg-surface/90 px-3 py-1.5 text-xs text-content shadow-sm backdrop-blur',
        'motion-safe:animate-fade-in',
        className
      )}
      data-stage={state.stage}
      // It sits on the photo, where a press would otherwise redraw a tool.
      onPointerDown={(e) => e.stopPropagation()}
    >
      {WORKING.has(state.stage) && <Spinner size="sm" label="" aria-hidden />}
      {state.stage === 'done' && onServer && <CheckIcon />}
      <span aria-hidden className="tabular-nums">
        {text}
      </span>
      {hint && (
        <span aria-hidden className="-ml-1 text-content-secondary">
          · {hint}
        </span>
      )}
      <span className="sr-only" aria-live="polite">
        {announced}
      </span>
      {WORKING.has(state.stage) && !state.noTool && onKeep && (
        <Button type="button" size="sm" variant="ghost" onClick={onKeep}>
          {t('scan.serverTrace.keep')}
        </Button>
      )}
      {state.stage === 'busy' && onRetry && (
        <Button type="button" size="sm" variant="ghost" onClick={onRetry}>
          {t('error.tryAgain')}
        </Button>
      )}
      {state.stage === 'done' && canSwitch && onSwitch && (
        <SegmentedControl
          size="sm"
          className="shrink-0"
          value={onServer ? 'server' : 'device'}
          onChange={(side) => {
            if (side !== (onServer ? 'server' : 'device')) onSwitch();
          }}
          options={[
            { value: 'device', label: t('scan.serverTrace.side.device') },
            { value: 'server', label: t('scan.serverTrace.side.server') },
          ]}
          aria-label={t('scan.serverTrace.side.label')}
        />
      )}
    </div>
  );
}

function SparkIcon() {
  return (
    <svg
      aria-hidden
      className="h-3.5 w-3.5 text-accent"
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
      className="h-3.5 w-3.5 text-success"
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
