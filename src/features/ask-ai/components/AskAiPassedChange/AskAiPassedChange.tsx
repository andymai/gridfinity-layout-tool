import { useCallback, useSyncExternalStore } from 'react';
import type { PassedChange } from '@/agent/client/session';
import { useLayoutStore } from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { Button, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { isPrepareFailure } from '@/agent/contract/prepareFailure';
import { OPEN_COPY_SETTINGS, OPEN_EXPORT, SEND_REPORT } from '@/agent/contract/toolNames';
import { subscribeDesignOnScreen } from '../../adapter';
import type { AskAiMode } from '../../utils/askAiMode';
import { COARSE_TARGET } from '../../utils/coarseTarget';
import { passedElsewhere } from '../../utils/passedTarget';

export interface AskAiPassedChangeProps {
  readonly change: PassedChange;
  readonly toolMode: AskAiMode | null;
  readonly onReview: () => void;
  readonly disabled?: boolean;
  readonly touch?: boolean;
}

function subscribe(listener: () => void): () => void {
  const stops = [
    useLayoutStore.subscribe(listener),
    useSharedPreviewStore.subscribe(listener),
    subscribeDesignOnScreen(listener),
  ];
  return () => stops.forEach((stop) => stop());
}

/** A change card that a new question passed, as a row that brings the card back. */
export function AskAiPassedChange({
  change: { call, title, data, problem, partly: isPartly },
  toolMode,
  onReview,
  disabled = false,
  touch = false,
}: AskAiPassedChangeProps) {
  const t = useTranslation();
  const elsewhere = useSyncExternalStore(
    subscribe,
    useCallback(() => passedElsewhere(data, toolMode), [data, toolMode])
  );
  const window = call.name === OPEN_EXPORT || call.name === OPEN_COPY_SETTINGS;
  const label = isPartly
    ? t('askAi.passed.partly')
    : window
      ? t('askAi.step.notOpened')
      : call.name === SEND_REPORT
        ? t('askAi.report.notSent')
        : t('askAi.step.notApplied');
  const note = isPartly
    ? t('askAi.passed.saved')
    : elsewhere === 'layout'
      ? t('askAi.passed.openLayout')
      : elsewhere === 'design'
        ? t('askAi.passed.openDesign', { tool: t('toolSwitcher.binDesigner') })
        : problem === undefined
          ? null
          : // This reason tells the model what to say.
            problem === null || isPrepareFailure(problem)
            ? t('askAi.passed.failed')
            : t('askAi.passed.refused', { reason: problem });
  return (
    <section
      aria-label={label}
      className="flex animate-fade-in-up items-center gap-3 rounded-xl border border-stroke-subtle bg-surface/50 py-2.5 pr-2.5 pl-3"
    >
      <div className="min-w-0 flex-1">
        <p className="text-micro font-semibold tracking-wide text-content-tertiary uppercase">
          {label}
        </p>
        <p className="mt-0.5 truncate text-sm font-medium text-content">
          {title || t('askAi.change.title')}
        </p>
        {note !== null && (
          <p className="mt-0.5 text-xs text-content-secondary [overflow-wrap:anywhere]">{note}</p>
        )}
      </div>
      {!isPartly && (
        <Button
          size="sm"
          variant="secondary"
          touchTarget={touch}
          className={cn('h-8 flex-none px-3', COARSE_TARGET)}
          disabled={disabled || elsewhere !== null}
          onClick={onReview}
        >
          {t('askAi.passed.review')}
        </Button>
      )}
    </section>
  );
}
