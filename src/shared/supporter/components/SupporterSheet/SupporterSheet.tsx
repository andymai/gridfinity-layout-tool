import { useEffect, useRef } from 'react';
import type { JSX, ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useToastStore } from '@/core/store/toast';
import { Button, cn, Dialog } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import type { SupporterSheetFrom } from '@/shared/analytics/posthog/events';
import {
  openCheckout,
  payForChoice,
  reloadOffer,
  signInForChoice,
  useCheckout,
} from '../../checkout';
import type { ChoiceNote } from '../../checkout';
import { priceText } from '../../priceText';
import { useSupporter, useSupporterNow } from '../../supporterStore';
import { untilDate } from '../../supporterUntil';
import { SupporterChoices } from './SupporterChoices';
import { SupporterWait } from './SupporterWait';
import { useWaitText } from './useWaitText';

export interface SupporterSheetProps {
  /** The tool on screen. */
  readonly tool: 'layout' | 'designer' | 'baseplate';
  readonly from: SupporterSheetFrom;
  /** What the maker must know before what they want runs, such as where a photo goes. */
  readonly children?: ReactNode;
  readonly onClose: () => void;
  /**
   * The account has Supporter time now. Runs one time, and the host closes the sheet.
   * `here`: the maker paid or signed in from this sheet, so what waited can run.
   */
  readonly onSupporter: (here: boolean) => void;
}

/** Stands for the link in the sentence, because each language puts it in another place. */
const LINK = '\n';

const NOTES: Readonly<Record<ChoiceNote, string>> = {
  failed: 'askAi.credits.failed',
  cancelled: 'supporter.sheet.cancelled',
  notPaid: 'supporter.sheet.notPaid',
};

/** What a Supporter gets and what it costs, the payment in a tab of its own, and the wait for it. */
export function SupporterSheet({
  tool,
  from,
  children,
  onClose,
  onSupporter,
}: SupporterSheetProps): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const { offer, offerFailed, choice, stage } = useCheckout(
    useShallow((state) => ({
      offer: state.offer,
      offerFailed: state.offerFailed,
      choice: state.choice,
      stage: state.stage,
    }))
  );
  const signedOut = useSessionStore((s) => s.status === 'anonymous');
  const has = useSupporterNow('traces').until !== null;
  const choices = useRef<HTMLDivElement>(null);
  const waiting = useRef<HTMLDivElement>(null);

  const arrived = useRef((_here: boolean): void => {});
  useEffect(() => {
    arrived.current = (here) => {
      const { until } = useSupporter.getState();
      if (until !== null) {
        const message = t('supporter.sheet.arrived', { date: untilDate(locale, until) });
        useToastStore.getState().addToast({ message, type: 'success' });
      }
      onSupporter(here);
    };
  });
  useEffect(() => openCheckout({ from, onSupporter: (here) => arrived.current(here) }), [from]);

  const product = offer?.products.find(({ id }) => id === choice);
  const chosen = product ? { days: product.days, price: priceText(locale, product.price) } : null;
  const wait = useWaitText(stage, chosen);
  const waits = stage.at === 'waiting' || stage.at === 'signIn';
  const note = stage.at === 'choose' && stage.note !== null ? t(NOTES[stage.note]) : null;

  // The control in focus goes away with its stage. The first stage has the focus from the dialog.
  const shape = stage.at === 'waiting' && stage.paidAt !== null ? 'paid' : stage.at;
  const lastShape = useRef(shape);
  useEffect(() => {
    if (lastShape.current === shape) return;
    lastShape.current = shape;
    if (shape === 'opening') return;
    const stageNow = waiting.current ?? choices.current;
    stageNow?.querySelector<HTMLElement>('[data-stage-focus]')?.focus({ preventScroll: true });
  }, [shape]);

  const title = t(has ? 'supporter.sheet.titleMore' : 'supporter.sheet.title');
  const [beforeLink, afterLink] = t('supporter.sheet.agree', { terms: LINK }).split(LINK);

  return (
    <Dialog.Root
      open
      onClose={onClose}
      size="2xl"
      mobilePresentation="sheet"
      initialFocus="container"
    >
      <Dialog.Header title={title} closeAriaLabel={t('common.close')} />
      <Dialog.Body>
        <p role="status" className="sr-only">
          {wait?.join(' ') ?? note}
        </p>
        {/* Both stages share one cell, so the sheet keeps its height from one to the other. */}
        <div className="grid" aria-busy={offer === null && !offerFailed}>
          <div
            ref={choices}
            // Not `invisible`: the buttons put a transition on that too, and take no focus while it starts.
            className={cn('col-start-1 row-start-1 space-y-4', waits && 'opacity-0')}
            aria-hidden={waits}
            inert={waits}
          >
            <p className="text-sm text-balance text-content-secondary">
              {t('supporter.sheet.reason')}
            </p>
            {offerFailed ? (
              <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center">
                <p className="text-sm text-content">{t('supporter.sheet.loadFailed')}</p>
                <Button type="button" className="min-h-[44px]" onClick={() => void reloadOffer()}>
                  {t('askAi.retry')}
                </Button>
              </div>
            ) : (
              <SupporterChoices
                products={offer?.products ?? null}
                choice={choice}
                locked={stage.at === 'opening'}
              />
            )}
            <div className="space-y-1.5 text-xs text-content-secondary">
              <p className={cn(offer === null && 'invisible')}>
                {t('supporter.sheet.start', offer?.start ?? { traces: '', questions: '' })}
              </p>
              <p>{t('supporter.sheet.once')}</p>
              {children !== undefined && <p>{children}</p>}
            </div>
            <div className="space-y-2.5">
              <p
                className={cn(
                  'min-h-5 text-sm',
                  note === null ? 'text-content-secondary' : 'text-warning'
                )}
              >
                {note ?? t(signedOut ? 'supporter.sheet.signIn' : 'supporter.sheet.newTab')}
              </p>
              {signedOut ? (
                <div className="grid gap-2 md:grid-cols-2">
                  <Button
                    type="button"
                    variant="primary"
                    className="min-h-[44px]"
                    disabled={offer === null}
                    onClick={() => signInForChoice('google')}
                  >
                    {t('auth.signInWithGoogle')}
                  </Button>
                  <Button
                    type="button"
                    className="min-h-[44px]"
                    disabled={offer === null}
                    onClick={() => signInForChoice('github')}
                  >
                    {t('auth.signInWithGithub')}
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  fullWidth
                  className="min-h-[44px]"
                  disabled={chosen === null}
                  loading={stage.at === 'opening'}
                  onClick={() => void payForChoice(tool, t('askAi.credits.opening'))}
                >
                  {stage.at === 'opening'
                    ? t('askAi.credits.opening')
                    : chosen === null
                      ? title
                      : t('supporter.sheet.buy', chosen)}
                </Button>
              )}
              <p className="text-xs text-content-tertiary">
                {beforeLink}
                <a
                  className="underline underline-offset-2 hover:text-content pointer-coarse:py-4"
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t('settings.termsOfService')}
                </a>
                {afterLink}
              </p>
            </div>
          </div>
          {(stage.at === 'waiting' || stage.at === 'signIn') && wait !== null && (
            <div ref={waiting} className="col-start-1 row-start-1 grid">
              <SupporterWait stage={stage} text={wait} />
            </div>
          )}
        </div>
      </Dialog.Body>
    </Dialog.Root>
  );
}
