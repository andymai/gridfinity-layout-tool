import { useEffect } from 'react';
import { SHORTCUTS } from '@/core/constants';
import { Button, IconButton, Tooltip, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { checkAskAiAvailability, useAskAiStore } from '../../store/askAiStore';

export interface AskAiButtonProps {
  /** Icon only, for a phone header with no room for one more label. */
  readonly iconOnly?: boolean;
}

const SPARKLE = (
  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 flex-none" fill="currentColor" aria-hidden="true">
    <path d="M8 1.2l1.55 4.25L13.8 7 9.55 8.55 8 12.8 6.45 8.55 2.2 7l4.25-1.55z" />
    <path d="M13 10.5l.55 1.45L15 12.5l-1.45.55L13 14.5l-.55-1.45L11 12.5l1.45-.55z" />
  </svg>
);

/** Opens and closes Ask AI. It shows only while the server's app door is open and the Labs flag is on. */
export function AskAiButton({ iconOnly = false }: AskAiButtonProps) {
  const t = useTranslation();
  const available = useAskAiStore((s) => s.available);
  const open = useAskAiStore((s) => s.open);
  const toggle = useAskAiStore((s) => s.toggle);

  useEffect(() => {
    void checkAskAiAvailability();
  }, []);

  if (!available) return null;
  if (iconOnly) {
    return (
      <IconButton
        aria-label={t('askAi.title')}
        pressed={open}
        aria-controls={open ? 'ask-ai-panel' : undefined}
        onClick={toggle}
      >
        {SPARKLE}
      </IconButton>
    );
  }
  return (
    <Tooltip content={t('help.shortcut.askAi')} shortcut={['Mod', SHORTCUTS.ASK_AI.toUpperCase()]}>
      <Button
        variant="ghost"
        size="sm"
        aria-pressed={open}
        aria-controls={open ? 'ask-ai-panel' : undefined}
        leftIcon={SPARKLE}
        className={cn(
          'h-[30px] gap-1.5 px-2.5',
          open
            ? 'bg-accent-muted font-semibold text-accent hover:bg-accent-muted'
            : 'text-content-secondary'
        )}
        onClick={toggle}
      >
        {t('askAi.title')}
      </Button>
    </Tooltip>
  );
}
