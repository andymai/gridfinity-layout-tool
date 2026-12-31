import { useEffect, useId, useRef } from 'react';
import { Button } from '@/design-system';
import { AskAiGlyph } from '@/features/ask-ai/components/AskAiGlyph';
import { reduceMotion } from '@/features/ask-ai/utils/reduceMotion';
import { useTranslation } from '@/i18n';

export type ReadScope = 'chat' | 'always';

export interface ReadAnswersProps {
  readonly disabled: boolean;
  readonly onAllow: (scope: ReadScope) => void;
  readonly onNotNow: () => void;
}

export interface AskAiReadConsentProps extends ReadAnswersProps {
  readonly request: string;
}

const PRIVACY_LINK = '/docs/introduction/your-data#ask-ai';

export function ReadNote() {
  const t = useTranslation();
  return (
    <p className="text-xs text-content-tertiary">
      {t('askAi.request.readNote')}{' '}
      <a
        className="text-accent underline underline-offset-2"
        href={PRIVACY_LINK}
        target="_blank"
        rel="noopener noreferrer"
      >
        {t('askAi.request.privacy')}
      </a>
    </p>
  );
}

export function ReadAnswers({ disabled, onAllow, onNotNow }: ReadAnswersProps) {
  const t = useTranslation();
  return (
    <>
      <Button
        variant="primary"
        className="flex-1 whitespace-nowrap"
        disabled={disabled}
        onClick={() => onAllow('chat')}
      >
        {t('askAi.request.allowChat')}
      </Button>
      <Button
        variant="secondary"
        className="flex-1 whitespace-nowrap"
        disabled={disabled}
        onClick={() => onAllow('always')}
      >
        {t('askAi.request.allowAlways')}
      </Button>
      <Button variant="ghost" className="basis-full" disabled={disabled} onClick={onNotNow}>
        {t('askAi.request.notNow')}
      </Button>
    </>
  );
}

export function AskAiReadConsent({ request, ...answers }: AskAiReadConsentProps) {
  const t = useTranslation();
  const headingId = useId();
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = card.current;
    if (el && typeof el.scrollIntoView === 'function')
      el.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }, [request]);
  return (
    <section
      ref={card}
      role="group"
      aria-labelledby={headingId}
      className="mt-6 animate-fade-in-up overflow-hidden rounded-xl border border-stroke bg-surface/50"
    >
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <span className="inline-flex h-7 w-7 flex-none items-center justify-center rounded-[7px] bg-accent-muted text-accent">
          <AskAiGlyph paths={['M3 4.5h10M3 8h10M3 11.5h6']} className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <p className="text-micro font-semibold tracking-wide text-content-tertiary uppercase">
            {t('askAi.request.eyebrow')}
          </p>
          <h3 id={headingId} className="text-sm leading-5 font-semibold text-content">
            {t('askAi.request.readTitle')}
          </h3>
        </div>
      </div>
      <div className="px-3.5 pb-3">
        <ReadNote />
      </div>
      <div className="flex flex-wrap gap-2 px-3.5 pb-3.5">
        <ReadAnswers {...answers} />
      </div>
    </section>
  );
}
