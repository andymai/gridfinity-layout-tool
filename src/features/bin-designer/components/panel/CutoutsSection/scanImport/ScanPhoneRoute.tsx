import { useId, useState } from 'react';
import type { RefObject } from 'react';
import { Button, Spinner, cn } from '@/design-system';
import { ArrowLeftIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { ScanQrCode } from './ScanQrCode';
import type { ScanSessionState, ScanSessionStep } from './useScanSession';

interface ScanPhoneRouteProps {
  readonly scan: ScanSessionState;
  readonly onBack: () => void;
  readonly backButtonRef: RefObject<HTMLButtonElement | null>;
  readonly onDownloadSheet: () => void;
  readonly onDownloadStrips: () => void;
}

/**
 * The phone route of the scan dialog: the QR code to the capture page, then,
 * from the moment the phone opens it, the steps of the scan as the phone
 * reaches them.
 */
export function ScanPhoneRoute({
  scan,
  onBack,
  backButtonRef,
  onDownloadSheet,
  onDownloadStrips,
}: ScanPhoneRouteProps) {
  const t = useTranslation();
  const codeId = useId();
  const [codeOpen, setCodeOpen] = useState(false);
  const connected = scan.step !== null;
  // A connected phone has no more use for the code, so it folds away.
  const showCode = !connected || codeOpen;

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        ref={backButtonRef}
        onClick={onBack}
        leftIcon={<ArrowLeftIcon size="xs" />}
        className="self-start"
      >
        {t('binDesigner.cutouts.scanImport.back')}
      </Button>
      {scan.phase === 'unavailable' || scan.phase === 'expired' ? (
        <p className="text-sm text-content-secondary">
          {t(
            scan.phase === 'expired'
              ? 'binDesigner.cutouts.scanImport.expired'
              : 'binDesigner.cutouts.scanImport.unavailable'
          )}
        </p>
      ) : scan.phase === 'waiting' && scan.url ? (
        <>
          {scan.step !== null && <PhoneSteps step={scan.step} />}
          {connected && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={codeOpen}
              aria-controls={codeOpen ? codeId : undefined}
              onClick={() => setCodeOpen((open) => !open)}
            >
              {t(
                codeOpen
                  ? 'binDesigner.cutouts.scanImport.hideCode'
                  : 'binDesigner.cutouts.scanImport.showCode'
              )}
            </Button>
          )}
          {showCode && (
            <div id={codeId} className="flex w-full flex-col items-center gap-4">
              <ScanQrCode url={scan.url} alt={t('binDesigner.cutouts.scanImport.qrAlt')} />
              <p className="text-sm text-content-secondary">
                {t('binDesigner.cutouts.scanImport.hint')}
              </p>
              {/* Fallback if the QR can't be scanned/rendered: the link itself. */}
              <p className="max-w-full break-all font-mono text-micro text-content-tertiary">
                {scan.url}
              </p>
              {!connected && (
                <p role="status" className="flex items-center gap-2 text-xs text-content-tertiary">
                  <Spinner size="sm" />
                  {t('binDesigner.cutouts.scanImport.waiting')}
                </p>
              )}
            </div>
          )}
          <div className="flex w-full flex-col items-center gap-1 rounded-lg border border-stroke-subtle bg-surface-elevated px-3 py-2.5">
            <Button type="button" variant="ghost" size="sm" onClick={onDownloadSheet}>
              {t('binDesigner.cutouts.scanImport.calibrationSheet')}
            </Button>
            <p className="text-xs text-content-tertiary">
              {t('binDesigner.cutouts.scanImport.calibrationSheetHelp')}
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={onDownloadStrips}>
              {t('binDesigner.cutouts.scanImport.measuringStrips')}
            </Button>
            <p className="text-xs text-content-tertiary">
              {t('binDesigner.cutouts.scanImport.measuringStripsHelp')}
            </p>
          </div>
          <PrivacyHint text={t('binDesigner.cutouts.scanImport.privacy')} />
        </>
      ) : (
        <p role="status" className="flex items-center gap-2 py-6 text-sm text-content-secondary">
          <Spinner size="sm" />
          {t('binDesigner.cutouts.scanImport.waiting')}
        </p>
      )}
    </>
  );
}

const STEP_ORDER: readonly ScanSessionStep[] = ['opened', 'photo', 'review', 'sent'];

const STEP_LABEL_KEYS = [
  'binDesigner.cutouts.scanImport.steps.connect',
  'binDesigner.cutouts.scanImport.steps.photo',
  'binDesigner.cutouts.scanImport.steps.trace',
  'binDesigner.cutouts.scanImport.steps.send',
] as const;

const STEP_STATUS_KEYS: Record<ScanSessionStep, string> = {
  opened: 'binDesigner.cutouts.scanImport.steps.status.opened',
  photo: 'binDesigner.cutouts.scanImport.steps.status.photo',
  review: 'binDesigner.cutouts.scanImport.steps.status.review',
  sent: 'binDesigner.cutouts.scanImport.steps.status.sent',
};

type StepState = 'done' | 'current' | 'next';

/** The step after the last one that the phone reached is the one in progress. */
function stepState(index: number, reached: number): StepState {
  if (index <= reached) return 'done';
  return index === reached + 1 ? 'current' : 'next';
}

function PhoneSteps({ step }: { readonly step: ScanSessionStep }) {
  const t = useTranslation();
  const reached = STEP_ORDER.indexOf(step);
  const done = step === 'sent';

  return (
    <div
      className="flex w-full flex-col gap-3 rounded-lg border border-stroke-subtle bg-surface-elevated px-4 py-3.5 text-left"
      data-step={step}
    >
      <ol aria-hidden className="flex flex-col gap-2.5">
        {STEP_LABEL_KEYS.map((key, index) => {
          const state = stepState(index, reached);
          return (
            <li key={key} data-state={state} className="flex items-center gap-2.5 text-sm">
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full',
                  state === 'done' && 'bg-success/15 text-success',
                  state === 'next' && 'ring-1 ring-inset ring-stroke'
                )}
              >
                {state === 'done' && <CheckMark />}
                {state === 'current' && <Spinner size="sm" />}
              </span>
              <span
                className={cn(
                  state === 'done' && 'text-content',
                  state === 'current' && 'font-medium text-content',
                  state === 'next' && 'text-content-tertiary'
                )}
              >
                {t(key)}
              </span>
            </li>
          );
        })}
      </ol>
      <p
        role="status"
        className={cn(
          'border-t border-stroke-subtle pt-2.5 text-sm',
          done ? 'font-medium text-success' : 'text-content-secondary'
        )}
      >
        {t(STEP_STATUS_KEYS[step])}
      </p>
    </div>
  );
}

function CheckMark() {
  return (
    <svg
      aria-hidden
      className="h-3 w-3"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}

function PrivacyHint({ text }: { readonly text: string }) {
  return (
    <span className="flex items-center justify-center gap-1.5 text-label text-content-tertiary">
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
    </span>
  );
}
