/** The scan page's guidance chrome: progress steps, capture guide, example photo and privacy note. */

import { useEffect, useId, useState } from 'react';
import { Button, Spinner } from '@/design-system';
import type { useTranslation } from '@/i18n';

export type Step = 'capture' | 'review' | 'done';

// In public/ so the lightweight scan bundle isn't bloated by the asset.
const SCAN_EXAMPLE_SRC = '/images/scan/scan-example.webp';

export function ProgressSteps({
  current,
  labels,
}: {
  readonly current: Step;
  readonly labels: readonly [string, string, string] | string[];
}) {
  const order: Step[] = ['capture', 'review', 'done'];
  const activeIndex = order.indexOf(current);
  return (
    <ol
      className="mx-auto mt-3 flex max-w-xs items-center justify-center gap-2"
      aria-label={labels.join(' · ')}
    >
      {order.map((s, i) => {
        const done = i < activeIndex;
        const active = i === activeIndex;
        return (
          <li key={s} className="flex items-center gap-2">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full text-label font-semibold ${
                active
                  ? 'bg-accent text-on-accent'
                  : done
                    ? 'bg-success/20 text-success'
                    : 'bg-surface-elevated text-content-tertiary'
              }`}
            >
              {done ? (
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20 6L9 17l-5-5" />
                </svg>
              ) : (
                i + 1
              )}
            </span>
            <span className={`text-xs ${active ? 'text-content' : 'text-content-tertiary'}`}>
              {labels[i]}
            </span>
            {i < order.length - 1 && <span className="h-px w-4 bg-stroke-subtle" />}
          </li>
        );
      })}
    </ol>
  );
}

const STEP_KEYS = [
  'scan.capture.step.flat',
  'scan.capture.step.reference',
  'scan.capture.step.straight',
] as const;

const MORE_TIP_KEYS = [
  'scan.capture.tip.paper',
  'scan.capture.tip.cardBeside',
  'scan.capture.tip.sheet',
  'scan.capture.tip.highUp',
  'scan.capture.tip.several',
] as const;

export function CaptureGuide({
  t,
  serverUpload = false,
}: {
  readonly t: ReturnType<typeof useTranslation>;
  /** The photo goes to the trace server, so the line says so. */
  readonly serverUpload?: boolean;
}) {
  const [more, setMore] = useState(false);
  const moreId = useId();
  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-4">
      <ScanExamplePhoto t={t} />
      <h2 className="text-center text-base font-medium">{t('scan.capture.heading')}</h2>
      <ol className="flex w-full flex-col gap-2.5">
        {STEP_KEYS.map((key, index) => (
          <li key={key} className="flex items-center gap-3 text-sm text-content">
            <span aria-hidden className={STEP_NUMBER}>
              {index + 1}
            </span>
            <span>{t(key)}</span>
          </li>
        ))}
      </ol>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={more}
        aria-controls={moreId}
        onClick={() => setMore(!more)}
      >
        {t('scan.capture.moreTips')}
        <svg
          aria-hidden
          className={`h-3.5 w-3.5 transition-transform ${more ? 'rotate-180' : ''}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </Button>
      {more && (
        <ul id={moreId} className="flex w-full flex-col gap-3">
          {MORE_TIP_KEYS.map((key) => (
            <GuideTip key={key} text={t(key)} />
          ))}
        </ul>
      )}
      <PrivacyNote text={t(serverUpload ? 'scan.capture.privacyServer' : 'scan.capture.privacy')} />
    </div>
  );
}

/** Success check or warning triangle, matching the card-status banner intent. */
export function CardStatusIcon({ ok }: { readonly ok: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`mt-0.5 shrink-0 ${ok ? 'text-success' : 'text-warning'}`}
    >
      {ok ? (
        <path d="M20 6L9 17l-5-5" />
      ) : (
        <>
          <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </>
      )}
    </svg>
  );
}

type T = ReturnType<typeof useTranslation>;

/** What a tap on the photo does, or, when the model cannot run, why it does nothing. */
export function ReviewHint({
  t,
  canRefine,
  many,
}: {
  readonly t: T;
  readonly canRefine: boolean;
  readonly many: boolean;
}) {
  return canRefine ? (
    <div className="flex w-full items-start gap-2.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2.5 text-left">
      <TapIcon />
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-semibold text-content">
          {t(many ? 'scan.review.confirmTitleMany' : 'scan.review.confirmTitle')}
        </p>
        <p className="text-xs text-content-secondary">
          {t(many ? 'scan.review.tapHintMany' : 'scan.review.tapHint')}
        </p>
      </div>
    </div>
  ) : (
    <p className="text-center text-xs text-content-tertiary">{t('scan.review.retakeHint')}</p>
  );
}

/** The outlines went on to the other device. */
export type SentTo = 'computer' | 'assistant';

const SENT_BODY = {
  computer: { one: 'scan.sent.body', many: 'scan.sent.bodyMany' },
  assistant: { one: 'scan.sent.assistantBody', many: 'scan.sent.assistantBodyMany' },
} as const;

export function SentScreen({
  t,
  count,
  sentTo = 'computer',
}: {
  readonly t: T;
  readonly count: number;
  readonly sentTo?: SentTo;
}) {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <SentIcon />
      <p className="text-lg font-medium">
        {t(count > 1 ? 'scan.sent.titleMany' : 'scan.sent.title')}
      </p>
      <p className="max-w-xs text-sm text-content-secondary">
        {t(count > 1 ? SENT_BODY[sentTo].many : SENT_BODY[sentTo].one)}
      </p>
    </div>
  );
}

function SentIcon() {
  return (
    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success/15 text-success">
      <svg
        width="28"
        height="28"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20 6L9 17l-5-5" />
      </svg>
    </div>
  );
}

/** Pointing-hand cue that the photo is tappable to re-select the tool. */
function TapIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="mt-0.5 shrink-0 text-accent"
    >
      <path d="M8 13V5a2 2 0 0 1 4 0v6" />
      <path d="M12 11V4a2 2 0 0 1 4 0v7" />
      <path d="M16 11V6a2 2 0 0 1 4 0v8a8 8 0 0 1-8 8 8 8 0 0 1-7-4l-2.5-4a2 2 0 0 1 3.4-2.1L8 13" />
    </svg>
  );
}

function GuideTip({ text }: { readonly text: string }) {
  return (
    <li className="flex items-start gap-3 text-sm text-content-secondary">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 6L9 17l-5-5" />
        </svg>
      </span>
      <span>{text}</span>
    </li>
  );
}

function ScanExamplePhoto({ t }: { readonly t: ReturnType<typeof useTranslation> }) {
  return (
    // Scaled whole, never cropped: the step numbers sit at fixed places on the photo. The width cap is the photo's 900 × 1101 shape at 32% of the screen height, so the steps show without a scroll. A short screen scrolls, so the photo keeps a least height there.
    <div className="relative w-full max-w-[calc(max(32dvh,11rem)*0.817)] overflow-hidden rounded-2xl border border-stroke bg-surface-elevated shadow-sm">
      <img
        src={SCAN_EXAMPLE_SRC}
        alt={t('scan.capture.exampleAlt')}
        className="block h-auto w-full select-none"
        draggable={false}
        decoding="async"
      />

      <StepMark step={1} leftPct={28} topPct={23} />
      <StepMark step={2} leftPct={80} topPct={30} />
      <StepMark step={3} leftPct={50} topPct={7} down />
    </div>
  );
}

const STEP_NUMBER =
  'flex h-6 min-w-6 shrink-0 items-center justify-center gap-0.5 rounded-full bg-surface-elevated px-1.5 text-label font-semibold text-content ring-1 ring-stroke';

function StepMark({
  step,
  leftPct,
  topPct,
  down = false,
}: {
  readonly step: number;
  readonly leftPct: number;
  readonly topPct: number;
  readonly down?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`absolute -translate-x-1/2 -translate-y-1/2 shadow-md ${STEP_NUMBER}`}
      style={{ left: `${leftPct}%`, top: `${topPct}%` }}
    >
      {step}
      {down && <StraightDownGlyph />}
    </span>
  );
}

function StraightDownGlyph() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v11" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  );
}

function PrivacyNote({ text }: { readonly text: string }) {
  return (
    <p className="flex items-center gap-1.5 text-center text-label text-content-tertiary">
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="3" y="11" width="18" height="11" rx="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
      </svg>
      {text}
    </p>
  );
}

const SLOW_HINT_MS = 8_000;

/** The picked photo and the step under way, from the moment the phone hands the file over. */
export function ProcessingScreen({
  t,
  photoUrl,
  stage,
}: {
  readonly t: ReturnType<typeof useTranslation>;
  readonly photoUrl: string;
  readonly stage: 'reading' | 'finding';
}) {
  // A browser that cannot show the file, such as Chrome with a HEIC photo, shows no picture.
  const [broken, setBroken] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_HINT_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" className="flex flex-col items-center gap-5 py-6">
      {!broken && (
        <div className="relative overflow-hidden rounded-xl border border-stroke-subtle shadow-lg">
          <img
            src={photoUrl}
            alt=""
            className="block max-h-72 max-w-full"
            onError={() => setBroken(true)}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-accent/25 to-transparent motion-safe:animate-trace-wait motion-reduce:hidden"
          />
        </div>
      )}
      <div className="flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-2.5 text-content-primary">
          <Spinner size="sm" />
          <p className="text-base font-medium">
            {t(stage === 'reading' ? 'scan.reading' : 'scan.processing')}
          </p>
        </div>
        {slow && (
          <p className="text-center text-sm text-content-secondary">{t('scan.processingSlow')}</p>
        )}
      </div>
    </div>
  );
}
