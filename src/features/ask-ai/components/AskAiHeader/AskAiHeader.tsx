import type { ReactNode, RefObject } from 'react';
import { Button, ChevronDownIcon, IconButton, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { COARSE_TARGET } from '../../utils/coarseTarget';

export interface AskAiHeaderProps {
  /** The conversation's title: its first question, or "New chat". */
  readonly title: string;
  /** Starts a new chat; the button hides without it. */
  readonly onNewChat?: () => void;
  readonly newChatDisabled?: boolean;
  /** Closes the panel, where its container has no close of its own. */
  readonly onClose?: () => void;
  /** Touch: 44 px targets and the sparkle, as on a phone. */
  readonly touch?: boolean;
  readonly onTitle?: () => void;
  readonly titleOpen?: boolean;
  readonly titleDisabled?: boolean;
  readonly titleRef?: RefObject<HTMLButtonElement | null>;
  readonly children?: ReactNode;
}

const SPARKLE = 'M8 1.2l1.55 4.25L13.8 7 9.55 8.55 8 12.8 6.45 8.55 2.2 7l4.25-1.55z';
const NEW_CHAT = [
  'M7 3H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9',
  'M11.5 2.3l2.2 2.2L8.2 10H6V7.8z',
];

/** The row above the chat: its title, the Beta badge, New chat, and a close where the container needs one. */
export function AskAiHeader({
  title,
  onNewChat,
  newChatDisabled,
  onClose,
  touch = false,
  onTitle,
  titleOpen = false,
  titleDisabled,
  titleRef,
  children,
}: AskAiHeaderProps) {
  const t = useTranslation();
  const icon = touch ? 'h-[18px] w-[18px]' : 'h-[15px] w-[15px]';
  const target = touch ? 'h-11 w-11 rounded-[10px]' : 'h-[30px] w-[30px]';
  return (
    <header
      className={cn(
        'relative flex flex-none items-center border-b border-stroke-subtle',
        touch ? 'h-[52px] gap-1.5 pr-1 pl-4' : 'h-12 gap-2 pr-3 pl-4'
      )}
    >
      {touch && (
        <svg viewBox="0 0 16 16" className="h-4 w-4 flex-none fill-accent" aria-hidden="true">
          <path d={SPARKLE} />
        </svg>
      )}
      <h2
        className={cn(
          'min-w-0 font-semibold tracking-[-0.01em] text-content',
          touch ? 'text-base' : 'text-sm',
          onTitle ? 'flex' : 'truncate'
        )}
      >
        {onTitle ? (
          <Button
            ref={titleRef}
            variant="ghost"
            aria-haspopup="menu"
            aria-expanded={titleOpen}
            title={t('askAi.history.title')}
            disabled={titleDisabled}
            className={cn(
              'h-8 min-w-0 gap-1 px-2 font-semibold tracking-[-0.01em] text-content',
              touch ? '-ml-1 text-base' : '-ml-2 text-sm',
              COARSE_TARGET
            )}
            onClick={onTitle}
          >
            <span className="min-w-0 truncate">{title}</span>
            <ChevronDownIcon
              size="xs"
              className={cn(
                'text-content-tertiary transition-transform motion-reduce:transition-none',
                titleOpen && 'rotate-180'
              )}
            />
          </Button>
        ) : (
          title
        )}
      </h2>
      <span className="flex-none rounded border border-stroke px-[5px] py-px text-[10px] font-medium tracking-[0.04em] text-content-secondary uppercase">
        {t('askAi.beta')}
      </span>
      <span className="flex-1" />
      {onNewChat && (
        <IconButton
          size="sm"
          aria-label={t('askAi.newChat')}
          title={t('askAi.newChat')}
          className={cn(target, 'flex-none text-content-secondary')}
          disabled={newChatDisabled}
          onClick={onNewChat}
        >
          <svg
            viewBox="0 0 16 16"
            className={icon}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {NEW_CHAT.map((d) => (
              <path key={d} d={d} />
            ))}
          </svg>
        </IconButton>
      )}
      {onClose && (
        <IconButton
          size="sm"
          aria-label={t('askAi.close')}
          title={t('askAi.close')}
          className={cn(target, 'flex-none text-content-secondary')}
          onClick={onClose}
        >
          <svg
            viewBox="0 0 16 16"
            className={icon}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </IconButton>
      )}
      {children}
    </header>
  );
}
