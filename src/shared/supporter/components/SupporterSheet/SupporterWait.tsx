import type { JSX } from 'react';
import { Button, cn, focusRing, Spinner, variantColors } from '@/design-system';
import { useTranslation } from '@/i18n';
import { backToChoices } from '../../checkout';
import type { CheckoutStage } from '../../checkout';
import { markingSignInTab, markSignInLink } from '../../returnTab';

export type WaitStage = Extract<CheckoutStage, { at: 'waiting' | 'signIn' }>;

export interface SupporterWaitProps {
  readonly stage: WaitStage;
  readonly text: readonly [string, string];
}

export function SupporterWait({ stage, text: [title, line] }: SupporterWaitProps): JSX.Element {
  const t = useTranslation();
  const { url, blocked } = stage;
  const signIn = stage.at === 'signIn';
  const paid = stage.at === 'waiting' && stage.paidAt !== null;
  const label = signIn
    ? t(blocked ? 'supporter.sheet.signInPage' : 'supporter.sheet.signInAgain')
    : t(blocked ? 'supporter.sheet.payPage' : 'supporter.sheet.payAgain');

  return (
    <div
      className="flex flex-col items-center justify-center gap-5 py-4 text-center outline-none"
      tabIndex={-1}
      data-stage-focus={paid ? '' : undefined}
    >
      {!blocked && <Spinner size="lg" aria-hidden="true" />}
      <div className="max-w-md space-y-1.5 text-balance">
        <p className="text-base font-medium text-content">{title}</p>
        <p className="text-sm text-content-secondary">{line}</p>
      </div>
      {!paid && (
        <div className="flex w-full max-w-xs flex-col items-stretch gap-2">
          <a
            href={url}
            target="_blank"
            // A tab for a sign-in must start with a copy of this tab's storage.
            rel={signIn ? 'opener' : 'noopener noreferrer'}
            data-stage-focus=""
            className={cn(
              'inline-flex min-h-[44px] items-center justify-center rounded-md px-4 py-2 text-sm font-medium',
              focusRing,
              blocked ? variantColors.primary : variantColors.secondary
            )}
            onClick={(event) => {
              if (!signIn) return;
              if (markingSignInTab(() => window.open(url, '_blank')) !== null)
                event.preventDefault();
              // A blocked tab leaves the click to the link itself, which no browser blocks.
              else markSignInLink();
            }}
          >
            {label}
          </a>
          <Button type="button" variant="ghost" className="min-h-[44px]" onClick={backToChoices}>
            {t('common.cancel')}
          </Button>
        </div>
      )}
    </div>
  );
}
