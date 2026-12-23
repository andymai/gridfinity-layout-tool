import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { costLineDue, thanksLineDue } from '@/agent/client/session';
import type { Exchange } from '@/agent/client/session';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { KOFI_URL } from '@/shared/constants/links';
import { claimAppSupportAsk } from '@/shared/support/appSupportAsk';
import { createSupportAsks } from '@/shared/support/kofiAsk';

// One for the page, so the panel's remount shows the line again and asks nothing again.
const supportAsks = createSupportAsks(() => claimAppSupportAsk());
const counted = new Set<number>();

/** One Ko-fi ask a week, shared with the docs panel and the export prompt. */
export function AskAiCostLine({ exchange }: { readonly exchange: Exchange }): JSX.Element | null {
  const t = useTranslation();
  const thanks = thanksLineDue(exchange);
  const due = thanks || costLineDue(exchange);
  const source = thanks ? 'ask_ai_apply_thanks' : 'ask_ai_cost_line';
  const { id } = exchange;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!due) return;
    let live = true;
    void supportAsks(id).then((show) => {
      if (!live || !show) return;
      setShown(true);
      if (counted.has(id)) return;
      counted.add(id);
      trackEvent('ask_ai_support_shown', { source });
    });
    return () => {
      live = false;
    };
  }, [due, id, source]);
  if (!shown) return null;
  return (
    <p className="text-xs text-content-tertiary">
      {t(thanks ? 'askAi.applyThanks' : 'askAi.costLine')}{' '}
      <a
        className="underline underline-offset-2 hover:text-content-secondary pointer-coarse:inline-flex pointer-coarse:min-h-[44px] pointer-coarse:items-center"
        href={KOFI_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackEvent('kofi_clicked', { source })}
      >
        {t('supporters.cta.button')}
      </a>
    </p>
  );
}
