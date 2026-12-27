import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { AskAiLink } from '@/shared/components/AskAiLink';
import { reloadApp } from '@/shared/pwa/staleRecovery';

interface BaseplatePreviewErrorProps {
  readonly wasmStatus: 'unloaded' | 'loading' | 'ready' | 'error' | 'unsupported';
}

export function BaseplatePreviewError({ wasmStatus }: BaseplatePreviewErrorProps) {
  const t = useTranslation();
  const engineFailed = wasmStatus === 'error' || wasmStatus === 'unsupported';
  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
      role="alert"
    >
      <div className="pointer-events-auto mx-4 max-w-sm rounded-lg border border-red-200 bg-red-50 px-5 py-4 text-center shadow-lg dark:border-red-800 dark:bg-red-950">
        <p className="text-sm font-medium text-red-800 dark:text-red-200">
          {wasmStatus === 'unsupported'
            ? t('baseplate.wasmUnsupported')
            : wasmStatus === 'error'
              ? t('baseplate.wasmLoadFailed')
              : t('baseplate.generationFailed')}
        </p>
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">
          {wasmStatus === 'unsupported'
            ? t('baseplate.wasmUnsupportedHint')
            : t('baseplate.errorRetryHint')}
        </p>
        {wasmStatus === 'error' && (
          <Button
            variant="secondary"
            className="mx-auto mt-3"
            onClick={() => reloadApp('baseplate_engine_retry', { dropWasmCache: true })}
          >
            {t('pwaUpdate.reload')}
          </Button>
        )}
        {!engineFailed && (
          <AskAiLink question={t('askAi.problem.plateBuild')} className="mx-auto mt-2 flex w-fit" />
        )}
      </div>
    </div>
  );
}
