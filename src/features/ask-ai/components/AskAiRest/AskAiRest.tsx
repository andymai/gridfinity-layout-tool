import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import type { Rest } from '@/agent/client/sessionTypes';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { DOCS_URL, KOFI_URL } from '@/shared/constants/links';
import { useCredits } from '../../hooks/useCredits';
import type { AskAiMode } from '../../utils/askAiMode';
import { sells } from '../../utils/effort';
import { AskAiCreditsOffer } from '../AskAiCreditsOffer';

export interface AskAiRestProps {
  readonly rest: Rest | null;
  /** The tool on screen. */
  readonly tool: AskAiMode;
}

/**
 * What the panel shows in place of the question field while Ask AI takes no
 * question: why, when it is back, how to go on now, and who pays.
 */
export function AskAiRest({ rest, tool }: AskAiRestProps): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const block = useRef<HTMLDivElement>(null);
  // The question field left with the keyboard focus in it. Without this, the next Tab starts at the top of the page.
  useEffect(() => {
    if (document.activeElement === document.body) block.current?.focus();
  }, []);
  const offers = sells(useCredits());
  const own = rest?.own === true;
  const limit = own ? (rest.limit ?? null) : null;
  const backAt = rest?.backAt ?? null;
  // The server's day starts at a UTC midnight, which is a time of this day for many makers.
  const time =
    backAt === null ? null : new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(backAt);
  return (
    <div
      ref={block}
      role="status"
      tabIndex={-1}
      className="flex flex-col gap-1.5 px-4 py-3 text-sm text-content-secondary outline-none!"
    >
      <p className="font-medium text-content">
        {t(own ? 'askAi.notice.dailyLimit' : 'askAi.notice.resting')}
      </p>
      {(limit !== null || time !== null) && (
        <p>
          {limit !== null && t('askAi.rest.ownCount', { count: limit })}
          {limit !== null && time !== null && ' '}
          {time !== null && t(own ? 'askAi.rest.ownBack' : 'askAi.rest.back', { time })}
        </p>
      )}
      {offers && (
        <div className="my-1.5 rounded-lg border border-stroke-subtle bg-surface p-3">
          <AskAiCreditsOffer tool={tool} from="rest" />
        </div>
      )}
      <p>
        <a
          className="text-accent underline underline-offset-2 pointer-coarse:inline-flex pointer-coarse:min-h-[44px] pointer-coarse:items-center"
          href={DOCS_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('askAi.rest.docs')}
        </a>
      </p>
      <p className="text-xs text-content-tertiary">
        {t('askAi.rest.supporters')}{' '}
        <a
          className="underline underline-offset-2 hover:text-content-secondary"
          href={KOFI_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackEvent('kofi_clicked', { source: 'ask_ai_rest' })}
        >
          {t('supporters.cta.button')}
        </a>
      </p>
    </div>
  );
}
