import { useEffect } from 'react';
import { SHORTCUTS } from '@/core/constants';
import { useSettingsStore } from '@/core/store/settings';
import { Button, IconButton, Tooltip, cn } from '@/design-system';
import { useTranslation } from '@/i18n';
import { ASK_AI_ICON_PATHS } from '@/shared/constants/iconPaths';
import { checkAskAiAvailability, useAskAiStore } from '../../store/askAiStore';

export interface AskAiButtonProps {
  /** Icon only, for a phone header with no room for one more label. */
  readonly iconOnly?: boolean;
}

const SPARKLE = (
  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 flex-none" fill="currentColor" aria-hidden="true">
    {ASK_AI_ICON_PATHS.map((d) => (
      <path key={d} d={d} />
    ))}
  </svg>
);

/** Opens and closes Ask AI. It shows only while Ask AI is available (`useAskAiStore`). */
export function AskAiButton({ iconOnly = false }: AskAiButtonProps) {
  const t = useTranslation();
  const available = useAskAiStore((s) => s.available);
  const open = useAskAiStore((s) => s.open);
  const toggle = useAskAiStore((s) => s.toggle);

  // A maker who hides Ask AI sends its server nothing, the status request included.
  const shows = useSettingsStore((s) => s.settings.showAskAi);
  useEffect(() => {
    if (shows) void checkAskAiAvailability();
  }, [shows]);

  if (!available) return null;
  if (iconOnly) {
    return (
      <IconButton
        data-ask-ai-button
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
        data-ask-ai-button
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
