import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { AskAiHeader } from '../AskAiHeader';

export interface AskAiOfflineProps {
  readonly onClose: () => void;
  /** Loads the panel's code again, once the reader is back online. */
  readonly onRetry?: () => void;
  readonly touch?: boolean;
}

/** In the panel's place when its code could not load without a connection. */
export function AskAiOffline({ onClose, onRetry, touch = false }: AskAiOfflineProps) {
  const t = useTranslation();
  return (
    <section
      aria-label={t('askAi.title')}
      className="flex h-full flex-col bg-surface-secondary text-content"
    >
      <AskAiHeader title={t('askAi.title')} onClose={onClose} touch={touch} />
      <p role="status" className="px-4 pt-6 pb-3 text-sm leading-5 text-content-secondary">
        {t('askAi.offlineLoad')}
      </p>
      {onRetry && (
        <div className="px-4">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {t('askAi.retry')}
          </Button>
        </div>
      )}
    </section>
  );
}
