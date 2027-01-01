import type { JSX } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import type { Waiting } from '../../checkout';
import { ThanksScene } from './ThanksScene';
import { useCanJoinWall } from './useCanJoinWall';

export interface SupporterThanksProps {
  readonly title: string;
  /** Until when the AI Pass runs. */
  readonly runs: string;
  /** What started by itself behind the sheet. */
  readonly backTo: Waiting | null;
  readonly onClose: () => void;
}

/** What a maker sees when their AI Pass arrives in front of them. */
export function SupporterThanks({
  title,
  runs,
  backTo,
  onClose,
}: SupporterThanksProps): JSX.Element {
  const t = useTranslation();
  const canJoin = useCanJoinWall();

  return (
    <div className="space-y-3 pb-2 text-center">
      <div className="-mx-[var(--space-2xl)] [@media(max-height:560px)]:hidden">
        <ThanksScene />
      </div>
      {/* Only the text fades in: the picture has a motion of its own. */}
      <div className="flex flex-col items-center gap-5 motion-safe:animate-fade-in-up">
        <div className="max-w-md space-y-2 text-balance">
          <h2 className="text-page font-semibold text-content">{title}</h2>
          <p className="text-base font-medium text-content">{runs}</p>
          <p className="text-sm text-content-secondary">{t('supporter.sheet.use')}</p>
        </div>
        <div className="flex w-full max-w-xs flex-col items-stretch gap-1">
          <Button
            type="button"
            variant="primary"
            className="min-h-[44px]"
            data-stage-focus=""
            onClick={onClose}
          >
            {t(backTo === null ? 'common.done' : `supporter.sheet.back.${backTo}`)}
          </Button>
          {/* The answer about the wall comes later, and the link must not move what shows by then. */}
          <div className="grid min-h-[44px] place-items-center">
            {canJoin && (
              <a
                className="py-3 text-sm text-content-secondary underline underline-offset-2 hover:text-content motion-safe:animate-fade-in"
                href="/supporters"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackEvent('supporters_page_opened', { source: 'supporter_sheet' })}
              >
                {t('supporter.sheet.wall')}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
