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

interface PreviewSkeletonProps {
  wasmStatus: WasmStatus;
  generationStatus: GenerationStatus;
  errorMessage?: string | null;
  onRetry?: () => void;
  /** Callback to revert to last known working state (undo) */
  onRevert?: () => void;
  /** Whether there's history to revert to */
  canRevert?: boolean;
  findCause?: ReactNode;
}

export function PreviewSkeleton({
  wasmStatus,
  generationStatus,
  errorMessage,
  onRetry,
  onRevert,
  canRevert = false,
  findCause,
}: PreviewSkeletonProps) {
  const t = useTranslation();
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
      return errorMessage
        ? t('binDesigner.preview.generationHelpTextWithError', { error: errorMessage })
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

  return (
    <div
      className="flex h-full w-full items-center justify-center bg-surface"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label={getMessage()}
    >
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
        {isError && (showRetry || showRevert) && (
          <div className="mt-3 flex items-center justify-center gap-2">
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
          </div>
        )}
        {buildFailed && findCause}
        {buildFailed && (
          <AskAiLink
            question={
              errorMessage
                ? t('askAi.problem.binBuildError', { error: errorMessage.slice(0, ERROR_CHARS) })
                : t('askAi.problem.binBuild')
            }
            className="mx-auto mt-2 flex w-fit"
          />
        )}
      </div>
    </div>
  );
}
