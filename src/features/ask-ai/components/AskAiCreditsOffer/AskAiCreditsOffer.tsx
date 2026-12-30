import { useEffect, useState } from 'react';
import type { JSX } from 'react';
import { CREDIT_PRICES, CREDITS_BACK_A_MONTH } from '@/agent/contract/credits';
import type { AuthProvider } from '@/core/sync/session/sessionApi';
import { useSessionStore } from '@/core/sync/session/useSession';
import { Button } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import { trackAskAiBuyCredits, trackAskAiCreditsOffer } from '@/shared/analytics/posthog/events';
import { useCredits } from '../../hooks/useCredits';
import type { AskAiMode } from '../../utils/askAiMode';
import { openPayment, PACK, signInToBuy } from '../../utils/buyCredits';
import type { LeaveEnd } from '../../utils/buyCredits';

export interface AskAiCreditsOfferProps {
  /** The tool on screen, which the reader comes back to. */
  readonly tool: AskAiMode;
  readonly from: 'menu' | 'rest';
  /** The reader wants the credits for Deep, so their chat uses it after the payment. */
  readonly deep?: boolean;
}

// One time for the page and each place, because the menu mounts the offer each time it opens.
const counted = new Set<AskAiCreditsOfferProps['from']>();

/** Stands for the link in the sentence, because each language puts it in another place. */
const LINK = '\n';

/** One pack of credits, and the way to pay for it. A reader without an account signs in first. */
export function AskAiCreditsOffer({
  tool,
  from,
  deep = false,
}: AskAiCreditsOfferProps): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const session = useSessionStore((s) => s.status);
  const signedOut = session === 'anonymous';
  const credits = useCredits();
  const had = credits?.left ?? 0;
  const freeAfter = deep && credits?.trial === 'signIn';
  const [leaving, setLeaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (session === 'unknown' || counted.has(from)) return;
    counted.add(from);
    trackAskAiCreditsOffer({ tool, from, signed_in: session === 'authenticated' });
  }, [tool, from, session]);
  // The browser can keep this page as it was, and show it again on Back.
  useEffect(() => {
    const back = (): void => setLeaving(false);
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);

  function leave(go: () => Promise<LeaveEnd>): void {
    setLeaving(true);
    setFailed(false);
    trackAskAiBuyCredits({ tool, from, signed_in: !signedOut });
    void go().then((end) => {
      setLeaving(end === 'left');
      setFailed(end === 'failed');
    });
  }
  const signIn = (provider: AuthProvider): void =>
    leave(() => signInToBuy(provider, { had, deep }));
  const price = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(PACK.usd);
  const [beforeLink, afterLink] = t('askAi.credits.agree', { terms: LINK }).split(LINK);
  const agreement = (
    <p className="text-xs text-balance text-content-secondary">
      {beforeLink}
      {/* Padding on an inline link gives a finger 44 px and keeps the height of the line. */}
      <a
        className="text-accent underline underline-offset-2 pointer-coarse:py-4"
        href="/terms"
        target="_blank"
        rel="noopener noreferrer"
      >
        {t('askAi.credits.terms')}
      </a>
      {afterLink}
    </p>
  );

  return (
    <div className="flex flex-col gap-2.5">
      <div className="space-y-0.5 text-balance">
        <p className="font-medium text-content">
          {t('askAi.credits.pack', { count: PACK.credits, price })}
        </p>
        <p className="text-xs text-content-secondary">{t('askAi.credits.uses', CREDIT_PRICES)}</p>
        <p className="pt-1 text-xs text-content-secondary">
          {t('askAi.credits.backRule', { limit: CREDITS_BACK_A_MONTH })}
        </p>
      </div>
      {signedOut ? (
        <>
          <p className="text-xs text-balance text-content-secondary">
            {t(freeAfter ? 'askAi.credits.signInFree' : 'askAi.credits.signIn')}
          </p>
          {agreement}
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="pointer-coarse:min-h-[44px]"
            disabled={leaving}
            onClick={() => signIn('google')}
          >
            {t('auth.signInWithGoogle')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="pointer-coarse:min-h-[44px]"
            disabled={leaving}
            onClick={() => signIn('github')}
          >
            {t('auth.signInWithGithub')}
          </Button>
        </>
      ) : (
        <>
          {agreement}
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="pointer-coarse:min-h-[44px]"
            disabled={leaving}
            onClick={() => leave(() => openPayment(tool, { had, deep }))}
          >
            {t(leaving ? 'askAi.credits.opening' : 'askAi.credits.buy', { count: PACK.credits })}
          </Button>
        </>
      )}
      {failed && (
        <p role="alert" className="text-xs text-warning">
          {t('askAi.credits.failed')}
        </p>
      )}
    </div>
  );
}
