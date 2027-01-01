import type { JSX } from 'react';
import { Button, Icon } from '@/design-system';
import { useTranslation } from '@/i18n';
import { trackEvent } from '@/shared/analytics/posthog';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { useCanJoinWall } from './useCanJoinWall';

export interface SupporterThanksProps {
  readonly title: string;
  readonly lines: readonly string[];
  readonly onDone: () => void;
}

/** What a maker sees when their AI Pass arrives in front of them. */
export function SupporterThanks({ title, lines, onDone }: SupporterThanksProps): JSX.Element {
  const t = useTranslation();
  const canJoin = useCanJoinWall();
  const [runs, ...more] = lines;

  return (
    <div className="flex flex-col items-center gap-5 pb-2 text-center motion-safe:animate-fade-in-up">
      <span className="grid size-16 place-items-center rounded-full bg-accent-muted text-accent [@media(max-height:560px)]:hidden">
        <Icon size="xl" fill="currentColor" stroke="none">
          <path d={ICON_PATHS.heart[0]} />
        </Icon>
      </span>
      <div className="max-w-md space-y-2 text-balance">
        <h2 className="text-page font-semibold text-content">{title}</h2>
        <p className="text-base font-medium text-content">{runs}</p>
        {more.map((line) => (
          <p key={line} className="text-sm text-content-secondary">
            {line}
          </p>
        ))}
      </div>
      <div className="flex w-full max-w-xs flex-col items-stretch gap-1">
        <Button
          type="button"
          variant="primary"
          className="min-h-[44px]"
          data-stage-focus=""
          onClick={onDone}
        >
          {t('common.done')}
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
  );
}
