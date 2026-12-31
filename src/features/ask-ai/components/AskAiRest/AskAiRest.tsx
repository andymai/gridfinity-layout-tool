import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import type { Rest } from '@/agent/client/sessionTypes';
import { Button } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { DOCS_URL, KOFI_URL } from '@/shared/constants/links';
import { useAllowance } from '../../hooks/useAllowance';
import { useCredits } from '../../hooks/useCredits';
import type { Support } from '../../hooks/useSupport';
import type { AskAiMode } from '../../utils/askAiMode';
import { sells } from '../../utils/effort';
import { restTime, sentences } from '@/shared/utils/restTime';
import { AskAiCreditsOffer } from '../AskAiCreditsOffer';

export interface AskAiRestProps {
  readonly rest: Rest | null;
  /** The tool on screen. */
  readonly tool: AskAiMode;
  /** Null: Supporter time is not on sale, or would not help now. */
  readonly support?: Support | null;
}

/**
 * What the panel shows in place of the question field while Ask AI takes no
 * question: why, when it is back, how to go on now, and who pays.
 */
export function AskAiRest({ rest, tool, support = null }: AskAiRestProps): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const block = useRef<HTMLDivElement>(null);
  // The question field left with the keyboard focus in it. Without this, the next Tab starts at the top of the page.
  useEffect(() => {
    if (document.activeElement === document.body) block.current?.focus();
  }, []);
  const offers = sells(useCredits());
  const own = rest?.own === true;
  // The day of a Supporter is not only the free questions.
  const { until, low } = useAllowance();
  const supporter = until !== null;
  const limit = own && !supporter ? rest.limit : null;
  // The refill pays for a question of this maker's own day, and it can come before the new day.
  const refill = own && low?.left === 0 ? low.moreAt : null;
  const backAt = Math.min(rest?.backAt ?? Infinity, refill ?? Infinity);
  const time = Number.isFinite(backAt) ? restTime(locale, backAt) : null;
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
          {sentences(locale, [
            limit !== null && t('askAi.rest.ownCount', { count: limit }),
            time !== null && t(own ? 'askAi.rest.ownBack' : 'askAi.rest.back', { time }),
          ])}
        </p>
      )}
      {offers && (
        <div className="my-1.5 rounded-lg border border-stroke-subtle bg-surface p-3">
          <AskAiCreditsOffer tool={tool} from="rest" />
        </div>
      )}
      {support !== null && (
        <Button
          type="button"
          variant="primary"
          className="my-1.5 self-start pointer-coarse:min-h-[44px]"
          onClick={() => support.open('question')}
        >
          {support.label}
        </Button>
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
      {support === null && (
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
      )}
    </div>
  );
}
