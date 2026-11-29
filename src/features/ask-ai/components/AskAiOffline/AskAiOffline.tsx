import { useTranslation } from '@/i18n';
import { AskAiHeader } from '../AskAiHeader';

export interface AskAiOfflineProps {
  readonly onClose: () => void;
  readonly touch?: boolean;
}

/** In the panel's place when its code could not load without a connection. */
export function AskAiOffline({ onClose, touch = false }: AskAiOfflineProps) {
  const t = useTranslation();
  return (
    <section
      aria-label={t('askAi.title')}
      className="flex h-full flex-col bg-surface-secondary text-content"
    >
      <AskAiHeader title={t('askAi.title')} onClose={onClose} touch={touch} />
      <p role="status" className="px-4 py-6 text-sm leading-5 text-content-secondary">
        {t('askAi.offlineLoad')}
      </p>
    </section>
  );
}
