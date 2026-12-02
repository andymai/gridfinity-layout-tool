import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Button, Spinner, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { OfferAnswer, SharpenState } from '../../useServerSharpen';

interface ServerTraceStatusProps {
  readonly state: SharpenState;
  /** True while the reader holds Compare, to show the other trace. */
  readonly comparing: boolean;
  readonly onCompare: (holding: boolean) => void;
  /** There is another trace to show: false when the server's is the only one. */
  readonly canCompare?: boolean;
  /** The trace on the photo is the server's, edited or not, rather than the device's. */
  readonly onServer: boolean;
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

/** A press longer than this only looks at the other trace; a shorter one switches to it. */
const HOLD_MS = 300;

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
 * server's own events, then whose trace shows, with a Compare button to hold
 * for the other one.
 */
export function ServerTraceStatus({
  state,
  comparing,
  onCompare,
  canCompare = true,
  onServer,
  onOffer,
  onKeep,
  onRetry,
  className,
}: ServerTraceStatusProps) {
  const t = useTranslation();
  const seconds = useSecondsSince(state.stage === 'starting' ? state.waitingSince : null);
  // The press under way: its pointer, when it began and what it began from.
  const press = useRef<{ id: number; at: number; wasOn: boolean } | null>(null);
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
        return t(onServer ? 'scan.serverTrace.status.done' : 'scan.serverTrace.status.device');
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

  // A screen reader hears each step once, and the wait turning slow, not every tick of the counters.
  const announced = useMemo(
    () => (hint ? `${text} · ${hint}` : text),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- see the note above
    [state.stage, onServer, hint, t]
  );

  const pressable = state.stage === 'done' && canCompare;
  // A button that goes away mid-press never sees its pointer lift.
  useEffect(() => {
    if (!pressable) press.current = null;
  }, [pressable]);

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

  // A pointer that slides off the button cancels its press.
  const letGo = (e: ReactPointerEvent) => {
    const p = press.current;
    if (p?.id !== e.pointerId) return;
    press.current = null;
    onCompare(p.wasOn);
  };

  return (
    <div
      className={cn(
        'pointer-events-auto flex max-w-[calc(100%-1rem)] items-center gap-2 rounded-2xl',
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
      {pressable && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-pressed={comparing}
          // A press shows the other trace at once. A tap keeps it; a longer
          // press only looks. iOS would end a long press with its callout.
          className="select-none touch-none [-webkit-touch-callout:none]"
          onPointerDown={(e) => {
            if (e.button !== 0 || press.current) return;
            // A touch captures its pointer, so a finger that slid off the
            // button would never leave it.
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
            press.current = { id: e.pointerId, at: Date.now(), wasOn: comparing };
            onCompare(!comparing);
          }}
          onPointerUp={(e) => {
            const p = press.current;
            if (p?.id !== e.pointerId) return;
            press.current = null;
            if (Date.now() - p.at >= HOLD_MS) onCompare(p.wasOn);
          }}
          onPointerLeave={letGo}
          onPointerCancel={letGo}
          onClick={(e) => {
            // The pointer handlers above took a pointer's click. One with no
            // pointer behind it comes from a key or an assistive device.
            if (e.detail === 0) onCompare(!comparing);
          }}
          onBlur={() => onCompare(false)}
        >
          {t('scan.serverTrace.compare')}
        </Button>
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
