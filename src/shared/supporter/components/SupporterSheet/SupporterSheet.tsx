import { useEffect, useRef, useState } from 'react';
import type { JSX, ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSessionStore } from '@/core/sync/session/useSession';
import { useToastStore } from '@/core/store/toast';
import { Button, cn, Dialog } from '@/design-system';
import { useCurrentLocale, useTranslation } from '@/i18n';
import type { SupporterSheetFrom } from '@/shared/analytics/posthog/events';
import { trackEvent } from '@/shared/analytics/posthog';
import { KOFI_NAME, KOFI_URL } from '@/shared/constants/links';
import {
  openCheckout,
  payForChoice,
  reloadOffer,
  signInForChoice,
  useCheckout,
} from '../../checkout';
import type { CheckoutStage, ChoiceNote, Offer, Waiting } from '../../checkout';
import { priceText } from '../../priceText';
import { useSupporter } from '../../supporterStore';
import { byEnd } from '../../supporterUntil';
import { useSheetTitle } from '../../useSheetTitle';
import { SupporterChoices } from './SupporterChoices';
import { SupporterThanks } from './SupporterThanks';
import { SupporterWait } from './SupporterWait';
import { useWaitText } from './useWaitText';

export interface SupporterSheetProps {
  readonly tool: 'layout' | 'designer' | 'baseplate';
  readonly from: SupporterSheetFrom;
  /** What `onSupporter` starts, for the text. */
  readonly waits?: Waiting | undefined;
  /** What the maker must know before what they want runs, such as where a photo goes. */
  readonly children?: ReactNode;
  readonly onClose: () => void;
  /**
   * The account has Supporter time now. Runs one time, and the sheet thanks the maker until they close it.
   * `here`: the maker paid or signed in from this sheet, so what waited can run.
   */
  readonly onSupporter?: (here: boolean) => void;
}

/** Stands for the link in the sentence, because each language puts it in another place. */
const LINK = '\n';

const NOTES: Readonly<Record<Exclude<ChoiceNote, 'notPaid'>, string>> = {
  failed: 'askAi.credits.failed',
  cancelled: 'supporter.sheet.cancelled',
};

type Shape = CheckoutStage['at'] | 'loading' | 'failed' | 'paid' | 'thanks';

/** The shapes of the choices while the prices come. */
const PRICES: ReadonlySet<Shape> = new Set(['loading', 'failed', 'choose']);

function shapeOf(stage: CheckoutStage, hasOffer: boolean, offerFailed: boolean): Shape {
  if (stage.at === 'waiting' && stage.paidAt !== null) return 'paid';
  if (stage.at !== 'choose' || hasOffer) return stage.at;
  return offerFailed ? 'failed' : 'loading';
}

/** Before the offer comes, its line keeps the place of one with numbers. */
const amountsOf = (offer: Offer | null): Record<string, number | string> => ({
  traces: offer?.start.traces ?? '00',
  questions: offer?.start.questions ?? '00',
  moreTraces: offer?.aDay.traces ?? '0',
  moreQuestions: offer?.aDay.questions ?? '0',
});

/**
 * The button that opens the payment page comes up where Cancel was. The choices also come back by
 * themselves, so for this long a press on it can be a second click, or one that was meant for Cancel.
 */
const MISPRESS_MS = 600;

/** What a Supporter gets and what it costs, the payment in a tab of its own, the wait for it, and the thanks. */
export function SupporterSheet({
  tool,
  from,
  waits: waitsFor,
  children,
  onClose,
  onSupporter,
}: SupporterSheetProps): JSX.Element {
  const t = useTranslation();
  const locale = useCurrentLocale();
  const { offer, offerFailed, choice, stage, goesOn } = useCheckout(
    useShallow((state) => ({
      offer: state.offer,
      offerFailed: state.offerFailed,
      choice: state.choice,
      stage: state.stage,
      goesOn: state.goesOn,
    }))
  );
  const signedOut = useSessionStore((s) => s.status === 'anonymous');
  const signInAgain = useSessionStore((s) => s.user?.signInAgain === true);
  const choices = useRef<HTMLDivElement>(null);
  const waiting = useRef<HTMLDivElement>(null);

  const thankYou = t('supporter.sheet.thanks');
  /** What the sheet says under its thanks. Null: no AI Pass arrived in it. */
  const [thanks, setThanks] = useState<readonly string[] | null>(null);
  const arrival = useRef({ now: (_here: boolean, _full: boolean): void => {}, later: () => {} });
  useEffect(() => {
    const passLine = (): string => {
      const { until } = useSupporter.getState();
      return byEnd(t, locale, until ?? 0, {
        date: 'supporter.sheet.arrived',
        member: 'supporter.sheet.arrivedMember',
        noEnd: 'supporter.sheet.arrivedNoEnd',
      });
    };
    arrival.current = {
      now: (here, full) => {
        const { offer: told } = useCheckout.getState();
        setThanks([
          passLine(),
          full && told !== null
            ? t('supporter.sheet.start', amountsOf(told))
            : t('supporter.sheet.use'),
          ...(here && waitsFor ? [t(`supporter.sheet.now.${waitsFor}`)] : []),
        ]);
        onSupporter?.(here);
      },
      later: () => {
        // The full-width mark of Japanese and Chinese has its own space.
        const message = [thankYou, passLine()].join(thankYou.endsWith('！') ? '' : ' ');
        useToastStore.getState().addToast({ message, type: 'success' });
      },
    };
  });
  useEffect(
    () =>
      openCheckout({
        from,
        waits: waitsFor,
        onSupporter: (here, full) => arrival.current.now(here, full),
        onLater: () => arrival.current.later(),
      }),
    [from, waitsFor]
  );

  const product = offer?.products.find(({ id }) => id === choice);
  const chosen = product ? { days: product.days, price: priceText(locale, product.price) } : null;
  const wait = useWaitText(stage, chosen, goesOn);
  const waitStage = stage.at === 'waiting' || stage.at === 'signIn' ? stage : null;
  const covered = waitStage !== null || thanks !== null;
  const why = stage.at === 'choose' ? stage.note : null;
  const note =
    why && t(why === 'notPaid' ? `supporter.sheet.notPaid.${goesOn ?? 'none'}` : NOTES[why]);

  // The control in focus goes away with its stage. The first stage has the focus from the dialog.
  const shape = thanks === null ? shapeOf(stage, offer !== null, offerFailed) : 'thanks';
  const lastShape = useRef(shape);
  const cancelLeftAt = useRef(0);
  useEffect(() => {
    const last = lastShape.current;
    if (last === shape) return;
    lastShape.current = shape;
    if (last === 'waiting' || last === 'signIn') cancelLeftAt.current = Date.now();
    if (shape === 'opening') return;
    const { activeElement } = document;
    const lost = activeElement === document.body || activeElement === choices.current;
    // The prices come by themselves, so they take the focus from no other control.
    if (PRICES.has(last) && PRICES.has(shape) && !lost) return;
    const stageNow = waiting.current ?? choices.current;
    const target = stageNow?.querySelector<HTMLElement>('[data-stage-focus]') ?? stageNow;
    target?.focus({ preventScroll: true });
  }, [shape]);

  const press = (openPage: () => void): void => {
    if (Date.now() - cancelLeftAt.current >= MISPRESS_MS) openPage();
  };

  const title = useSheetTitle();
  const [beforeLink, afterLink] = t('supporter.sheet.agree', { terms: LINK }).split(LINK);
  const [beforeKofi, afterKofi] = t('supporter.sheet.kofi', { kofi: LINK }).split(LINK);

  return (
    <Dialog.Root
      open
      onClose={onClose}
      size="2xl"
      mobilePresentation="sheet"
      initialFocus="container"
      aria-label={thankYou}
    >
      <Dialog.Header
        title={thanks === null ? title : undefined}
        closeAriaLabel={t('common.close')}
      />
      <Dialog.Body>
        <p role="status" className="sr-only">
          {thanks === null ? (wait?.join(' ') ?? note) : [thankYou, ...thanks].join(' ')}
        </p>
        {/* The choices and the wait share one cell, so the sheet keeps its height from one to the other. In a
            low window the choices scroll, and what is sticky stays in the part that shows. Nothing leads back
            from the thanks, so the sheet fits them. */}
        <div className="grid" aria-busy={offer === null && !offerFailed}>
          <div
            ref={choices}
            // Not `invisible`: the buttons put a transition on that too, and take no focus while it starts.
            className={cn(
              'col-start-1 row-start-1 space-y-4 outline-none',
              covered && 'opacity-0',
              thanks !== null && 'hidden'
            )}
            aria-hidden={covered}
            inert={covered}
            tabIndex={-1}
          >
            <p className="text-sm text-balance text-content-secondary">
              {t('supporter.sheet.reason')}
            </p>
            {signInAgain && (
              <p className="text-sm text-content">{t('supporter.kofi.signInAgain')}</p>
            )}
            <div className="relative">
              <div className={cn('space-y-4', offerFailed && 'invisible')}>
                <SupporterChoices
                  products={offer?.products ?? null}
                  choice={choice}
                  locked={stage.at === 'opening'}
                />
                <div className="space-y-1.5 text-xs text-content-secondary">
                  <p className={cn(offer === null && 'invisible')}>
                    {t('supporter.sheet.start', amountsOf(offer))}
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
                        onClick={() => press(() => signInForChoice('google'))}
                      >
                        {t('auth.signInWithGoogle')}
                      </Button>
                      <Button
                        type="button"
                        className="min-h-[44px]"
                        disabled={offer === null}
                        onClick={() => press(() => signInForChoice('github'))}
                      >
                        {t('auth.signInWithGithub')}
                      </Button>
                    </div>
                  ) : chosen === null ? (
                    <div
                      aria-hidden="true"
                      className="h-11 animate-pulse rounded-md bg-surface-elevated motion-reduce:animate-none"
                    />
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      fullWidth
                      className="min-h-[44px]"
                      loading={stage.at === 'opening'}
                      onClick={() =>
                        press(() => void payForChoice(tool, t('askAi.credits.opening')))
                      }
                    >
                      {stage.at === 'opening'
                        ? t('askAi.credits.opening')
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
                  <p className="text-xs text-content-tertiary">
                    {beforeKofi}
                    <a
                      className="underline underline-offset-2 hover:text-content pointer-coarse:py-4"
                      href={KOFI_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackEvent('kofi_clicked', { source: 'supporter_sheet' })}
                    >
                      {KOFI_NAME}
                    </a>
                    {afterKofi}
                  </p>
                </div>
              </div>
              {offerFailed && (
                <div role="alert" className="absolute inset-0 grid">
                  <div className="sticky inset-y-0 flex flex-col items-center gap-3 self-center py-4 text-center">
                    <p className="text-sm text-content">{t('supporter.sheet.loadFailed')}</p>
                    <Button
                      type="button"
                      className="min-h-[44px]"
                      data-stage-focus=""
                      onClick={() => void reloadOffer()}
                    >
                      {t('askAi.retry')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
          {covered && (
            <div ref={waiting} className="sticky inset-y-0 col-start-1 row-start-1 self-center">
              {thanks !== null && (
                <SupporterThanks title={thankYou} lines={thanks} onDone={onClose} />
              )}
              {waitStage !== null && wait !== null && (
                <SupporterWait stage={waitStage} text={wait} />
              )}
            </div>
          )}
        </div>
      </Dialog.Body>
    </Dialog.Root>
  );
}
