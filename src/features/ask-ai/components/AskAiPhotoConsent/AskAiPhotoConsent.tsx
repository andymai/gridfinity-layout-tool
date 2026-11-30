import { useEffect, useId, useRef } from 'react';
import type { AskPhoto } from '@/agent/client/session';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';

export interface AskAiPhotoConsentProps {
  readonly photo: AskPhoto;
  /** An answer streams, or a new photo is being made ready. */
  readonly disabled?: boolean;
  /** Sends the question with its photo, and photos go without this card from then on, on this device. */
  readonly onSend: () => void;
  /** Sends nothing; the question and the photo go back to the composer. */
  readonly onNotNow: () => void;
}

const PRIVACY_LINK = '/docs/introduction/your-data#ask-ai';

const reduceMotion = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The first photo on this device asks once, in the chat, before it goes. */
export function AskAiPhotoConsent({
  photo,
  disabled = false,
  onSend,
  onNotNow,
}: AskAiPhotoConsentProps) {
  const t = useTranslation();
  const headingId = useId();
  const card = useRef<HTMLElement>(null);
  // The whole card comes into view, so its buttons are never below the fold.
  useEffect(() => {
    const el = card.current;
    if (el && typeof el.scrollIntoView === 'function')
      el.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }, []);
  return (
    <section
      ref={card}
      role="group"
      aria-labelledby={headingId}
      className="mb-6 animate-fade-in-up overflow-hidden rounded-xl border border-stroke-strong bg-surface/50 shadow-[var(--shadow-floating)]"
    >
      <div className="flex gap-3 px-3.5 pt-3">
        <img
          src={`data:image/jpeg;base64,${photo.data}`}
          alt={t('askAi.photo.alt')}
          className="h-16 w-16 flex-none rounded-lg border border-stroke-subtle object-cover"
        />
        <div className="min-w-0">
          <p className="text-micro font-semibold tracking-wide text-content-tertiary uppercase">
            {t('askAi.photo.eyebrow')}
          </p>
          <h3 id={headingId} className="text-sm leading-5 font-semibold text-content">
            {t('askAi.photo.title')}
          </h3>
        </div>
      </div>
      <p className="px-3.5 pt-2.5 text-xs leading-4 text-content-secondary">
        {t('askAi.photo.note')}{' '}
        <a
          className="text-accent underline underline-offset-2"
          href={PRIVACY_LINK}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('askAi.request.privacy')}
        </a>
      </p>
      <div className="flex flex-wrap gap-2 p-3.5">
        <Button
          variant="primary"
          className="flex-1 whitespace-nowrap"
          disabled={disabled}
          onClick={onSend}
        >
          {t('askAi.photo.send')}
        </Button>
        <Button variant="ghost" className="flex-1" onClick={onNotNow}>
          {t('askAi.request.notNow')}
        </Button>
      </div>
    </section>
  );
}
