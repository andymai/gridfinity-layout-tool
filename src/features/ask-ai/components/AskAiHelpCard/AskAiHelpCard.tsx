import { useEffect, useRef } from 'react';
import { SHORTCUTS } from '@/core/constants';
import { IconButton, Kbd, cn, formatShortcut } from '@/design-system';
import { useTranslation } from '@/i18n';
import { commandsFor } from '../../commands/commands';
import type { AskAiMode } from '../../utils/askAiMode';
import { COARSE_TARGET } from '../../utils/coarseTarget';

export interface AskAiHelpCardProps {
  readonly mode: AskAiMode;
  readonly onClose: () => void;
  /** Touch: Close keeps a 44 px target. */
  readonly touch?: boolean;
}

const BODIES: Record<AskAiMode, string> = {
  layout: 'askAi.empty.layout.body',
  designer: 'askAi.empty.designer.body',
  baseplate: 'askAi.empty.baseplate.body',
};

/** What /help shows: what Ask AI does in this tool, its commands and its keys. It stays in the app. */
export function AskAiHelpCard({ mode, onClose, touch = false }: AskAiHelpCardProps) {
  const t = useTranslation();
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = card.current;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <section
      ref={card}
      aria-label={t('askAi.help.title')}
      className="animate-fade-in-up rounded-xl border border-stroke-subtle bg-surface/50 p-3.5"
    >
      <div className="flex items-start gap-2">
        <h3 className="flex-1 text-sm font-semibold text-content">{t('askAi.help.title')}</h3>
        <IconButton
          size="sm"
          touchTarget={touch}
          aria-label={t('common.close')}
          className={cn('-mt-1 -mr-1 h-7 w-7 text-content-tertiary', COARSE_TARGET)}
          onClick={onClose}
        >
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.6}
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </IconButton>
      </div>
      <p className="mt-1 text-xs leading-5 text-content-secondary">{t(BODIES[mode])}</p>
      <dl className="mt-3 space-y-2 text-xs">
        {commandsFor(mode).map((command) => (
          <div key={command.name}>
            <dt className="font-mono leading-5 font-semibold text-content">
              /{command.name}
              {command.argsKey && (
                <span className="font-normal text-content-tertiary"> {t(command.argsKey)}</span>
              )}
            </dt>
            <dd className="leading-4 text-content-secondary">{t(command.descriptionKey)}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-3 space-y-1 text-xs text-content-tertiary">
        <li className="flex items-center gap-1.5">
          <Kbd>{formatShortcut(['Mod', SHORTCUTS.ASK_AI.toUpperCase()])}</Kbd>
          {t('askAi.help.shortcut')}
        </li>
        <li className="flex items-center gap-1.5">
          <Kbd>/</Kbd>
          {t('askAi.help.slash')}
        </li>
      </ul>
    </section>
  );
}
