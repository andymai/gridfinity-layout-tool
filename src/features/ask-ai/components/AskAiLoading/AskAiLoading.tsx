import { useEffect, useState } from 'react';
import { AskAiHeader } from '@/features/ask-ai/components/AskAiHeader';
import { useTranslation } from '@/i18n';

const TEXT_DELAY_MS = 300;

export interface AskAiLoadingProps {
  readonly onClose: () => void;
}

export function AskAiLoading({ onClose }: AskAiLoadingProps) {
  const t = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), TEXT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <section
      aria-label={t('askAi.title')}
      className="flex h-full w-full min-w-0 flex-col border-l border-stroke-subtle bg-surface-secondary text-content"
    >
      <AskAiHeader title={t('askAi.title')} onClose={onClose} />
      <p role="status" className="px-4 pt-6 text-sm leading-5 text-content-secondary">
        {slow && t('common.loading')}
      </p>
    </section>
  );
}
