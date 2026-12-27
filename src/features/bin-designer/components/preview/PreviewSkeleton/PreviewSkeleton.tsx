/**
 * Loading skeleton for the 3D preview.
 * Shows a pulsing placeholder while WASM initializes or mesh generates.
 * Error states include a retry button to recover from transient failures.
 */

import type { ReactNode } from 'react';
import type { WasmStatus, GenerationStatus } from '@/features/bin-designer/types';
import { useTranslation } from '@/i18n';
import { Button } from '@/design-system';
import { AskAiLink } from '@/shared/components/AskAiLink';

// A kernel error can run to a page; the question needs only its start.
const ERROR_CHARS = 200;

/** The texts that quote an error put their own full stop after it. */
function withoutFullStop(sentence: string): string {
  return sentence.replace(/[.。]$/, '');
}

interface PreviewSkeletonProps {
  wasmStatus: WasmStatus;
  generationStatus: GenerationStatus;
  errorMessage?: string | null;
  errorCode?: string;
  /** Off for the other items, which do not have the settings that the bin advice names. */
  isBin?: boolean;
  onRetry?: () => void;
  /** Callback to revert to last known working state (undo) */
  onRevert?: () => void;
  /** Whether there's history to revert to */
  canRevert?: boolean;
  findCause?: ReactNode;
  /** An earlier model of this design, to keep in sight behind the message. */
  backdrop?: ReactNode;
}

export function PreviewSkeleton({
  wasmStatus,
  generationStatus,
  errorMessage,
  errorCode,
  isBin = true,
  onRetry,
  onRevert,
  canRevert = false,
  findCause,
  backdrop,
}: PreviewSkeletonProps) {
  const t = useTranslation();
  const timedOut = errorCode === 'TIMEOUT';
  const timeoutAdvice = timedOut && isBin ? t('binDesigner.preview.generationTimeout') : null;
  // The engine's own text for a timeout is in English and names bin settings.
  const engineError = timedOut ? null : errorMessage;
  const getMessage = () => {
    if (wasmStatus === 'loading') return t('binDesigner.preview.initializingEngine');
    if (wasmStatus === 'unsupported') return t('binDesigner.preview.engineUnsupported');
    if (wasmStatus === 'error') return t('binDesigner.preview.engineLoadFailed');
    if (generationStatus === 'generating') return t('binDesigner.preview.generatingMesh');
    if (generationStatus === 'error') return t('binDesigner.preview.generationFailed');
    return t('binDesigner.preview.loadingPreview');
  };

  const getHelpText = () => {
    if (wasmStatus === 'unsupported') return t('binDesigner.preview.engineUnsupportedHelpText');
    if (wasmStatus === 'error') return t('binDesigner.preview.engineLoadHelpText');
    if (generationStatus === 'error') {
      if (timeoutAdvice) return timeoutAdvice;
      return engineError
        ? t('binDesigner.preview.generationHelpTextWithError', {
            error: withoutFullStop(engineError),
          })
        : t('binDesigner.preview.generationHelpText');
    }
    return null;
  };

  const isError =
    wasmStatus === 'error' || wasmStatus === 'unsupported' || generationStatus === 'error';
  // Retrying is only offered where it can work. An unsupported browser fails
  // every attempt identically.
  const showRetry = onRetry !== undefined && wasmStatus !== 'unsupported';
  const showRevert = onRevert !== undefined && canRevert && generationStatus === 'error';
  const helpText = getHelpText();
  // An engine that did not load fails each build the same way, and no setting fixes it.
  const buildFailed =
    generationStatus === 'error' &&
    wasmStatus !== 'loading' &&
    wasmStatus !== 'unsupported' &&
    wasmStatus !== 'error';

  const buttons = isError && (showRetry || showRevert) && (
    <>
      {showRetry && (
        <Button
          variant="secondary"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-md bg-surface-elevated px-3 py-1.5 text-xs font-medium text-content-secondary shadow-sm transition-colors hover:bg-surface-hover hover:text-content"
          aria-label={t('binDesigner.retryLoading')}
          leftIcon={
            <svg
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          }
        >
          {t('binDesigner.retry')}
        </Button>
      )}
      {showRevert && (
        <Button
          variant="secondary"
          onClick={onRevert}
          className="inline-flex items-center gap-1.5 rounded-md bg-surface-elevated px-3 py-1.5 text-xs font-medium text-content-secondary shadow-sm transition-colors hover:bg-surface-hover hover:text-content"
          aria-label={t('binDesigner.revertToWorking')}
          leftIcon={
            <svg
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6"
              />
            </svg>
          }
        >
          {t('binDesigner.revertToWorking')}
        </Button>
      )}
    </>
  );
  const reason = timeoutAdvice ?? engineError;
  const question = reason
    ? t('askAi.problem.binBuildError', { error: withoutFullStop(reason).slice(0, ERROR_CHARS) })
    : t('askAi.problem.binBuild');
  const announce = {
    role: 'status',
    'aria-live': 'polite',
    'aria-atomic': true,
    'aria-label': getMessage(),
  } as const;

  if (backdrop) {
    return (
      <div className="flex h-full w-full flex-col bg-surface">
        <div className="min-h-0 flex-1 [&_canvas]:opacity-70">{backdrop}</div>
        <div
          {...announce}
          className="flex max-h-3/5 min-h-16 shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 overflow-y-auto border-t border-stroke-subtle bg-surface-secondary px-4 py-3"
        >
          <div className="min-w-0 max-w-xl">
            <p className="flex items-center gap-2 text-sm font-semibold text-content">
              {isError && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-500" />}
              {getMessage()}
            </p>
            {isError && (
              <p className="mt-0.5 text-xs text-content-secondary">
                {t('binDesigner.preview.lastGoodShown')}
              </p>
            )}
            {helpText && <p className="mt-0.5 text-xs text-content-tertiary">{helpText}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 [&>*]:mt-0 [&>div]:flex-row [&>div]:flex-wrap">
            {buttons}
            {buildFailed && findCause}
            {buildFailed && <AskAiLink question={question} />}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div {...announce} className="flex h-full w-full items-center justify-center bg-surface">
      <div className="text-center max-w-[240px]">
        <div
          className={`mx-auto mb-3 h-16 w-16 rounded-xl ${isError ? 'bg-red-500/10' : 'bg-surface-elevated animate-pulse motion-reduce:animate-none'} flex items-center justify-center`}
        >
          {isError ? (
            <svg
              className="h-8 w-8 text-red-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          ) : (
            <svg
              className="h-8 w-8 text-content-tertiary"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9"
              />
            </svg>
          )}
        </div>
        <p className={`text-sm font-medium ${isError ? 'text-red-400' : 'text-content-tertiary'}`}>
          {getMessage()}
        </p>
        {helpText && <p className="mt-1 text-xs text-content-tertiary">{helpText}</p>}
        {buttons && <div className="mt-3 flex items-center justify-center gap-2">{buttons}</div>}
        {buildFailed && findCause}
        {buildFailed && <AskAiLink question={question} className="mx-auto mt-2 flex w-fit" />}
      </div>
    </div>
  );
}
