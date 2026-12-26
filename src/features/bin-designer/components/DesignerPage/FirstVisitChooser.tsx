import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Button, IconButton, XIcon } from '@/design-system';
import { useTranslation } from '@/i18n';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { isTextEntryTarget } from '@/shared/utils/formControlTarget';

export type FirstVisitChoice = 'layout' | 'bin' | 'baseplate' | 'explore' | 'dismissed' | 'edited';

interface FirstVisitChooserProps {
  readonly onChoose: (choice: FirstVisitChoice) => void;
}

function ToolGlyph({ paths }: { readonly paths: readonly string[] }) {
  return (
    <svg
      className="h-5 w-5"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      aria-hidden="true"
    >
      {paths.map((d) => (
        <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d={d} />
      ))}
    </svg>
  );
}

const CHOICES: readonly {
  readonly value: FirstVisitChoice;
  readonly labelKey: string;
  readonly hintKey?: string;
  readonly icon: ReactNode;
}[] = [
  {
    value: 'layout',
    labelKey: 'binDesigner.chooser.layout',
    icon: <ToolGlyph paths={ICON_PATHS.dashboard} />,
  },
  {
    value: 'bin',
    labelKey: 'binDesigner.chooser.bin',
    hintKey: 'binDesigner.chooser.binHint',
    icon: <ToolGlyph paths={ICON_PATHS.cube} />,
  },
  {
    value: 'baseplate',
    labelKey: 'binDesigner.chooser.baseplate',
    icon: <ToolGlyph paths={ICON_PATHS.baseplate} />,
  },
];

const TITLE_ID = 'designer-first-visit-chooser-title';
const HINT_ID = 'designer-first-visit-chooser-hint';

export function FirstVisitChooser({ onChoose }: FirstVisitChooserProps) {
  const t = useTranslation();
  const firstChoiceRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement;
    firstChoiceRef.current?.focus();
    return () => {
      const current = document.activeElement;
      if (current !== null && current !== document.body) return;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isTextEntryTarget(e.target)) return;
      e.preventDefault();
      onChoose('dismissed');
    };
    // The panels over the preview listen on the document, and its tools on the window. A tool
    // can open after the card, so each key first moves the card to the end of the window's list.
    const goLast = () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.addEventListener('keydown', handleKeyDown);
    };
    window.addEventListener('keydown', goLast, true);
    return () => {
      window.removeEventListener('keydown', goLast, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onChoose]);

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4">
      <div
        className="pointer-events-auto flex max-h-full w-full max-w-sm flex-col rounded-xl border border-stroke-subtle bg-surface-elevated shadow-[var(--shadow-xl)] animate-slide-up duration-200"
        role="dialog"
        aria-labelledby={TITLE_ID}
        data-chooser-card=""
      >
        <div className="flex shrink-0 items-center justify-between gap-2 pb-2 pl-5 pr-3 pt-3">
          <h3 id={TITLE_ID} className="text-base font-semibold text-content">
            {t('binDesigner.chooser.title')}
          </h3>
          <IconButton
            variant="ghost"
            size="sm"
            aria-label={t('common.close')}
            onClick={() => onChoose('dismissed')}
          >
            <XIcon size="sm" />
          </IconButton>
        </div>
        <div className="min-h-0 space-y-2 overflow-y-auto px-3 py-1 scrollbar-thin">
          {CHOICES.map(({ value, labelKey, hintKey, icon }, i) => (
            <Button
              key={value}
              ref={i === 0 ? firstChoiceRef : undefined}
              type="button"
              variant="ghost"
              fullWidth
              onClick={() => onChoose(value)}
              data-chooser-choice={value}
              aria-label={t(labelKey)}
              aria-describedby={hintKey && HINT_ID}
              className="group flex items-center justify-start gap-3 rounded-lg border border-stroke-subtle bg-surface-secondary p-2.5 text-left transition-colors hover:border-accent/40 hover:bg-accent/5"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/15 text-accent transition-transform group-hover:scale-105">
                {icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-content">{t(labelKey)}</span>
                {hintKey && (
                  <span
                    id={HINT_ID}
                    className="mt-0.5 block text-balance text-xs font-normal text-content-secondary"
                  >
                    {t(hintKey)}
                  </span>
                )}
              </span>
              <svg
                className="h-4 w-4 shrink-0 text-content-tertiary transition-transform group-hover:translate-x-0.5 group-hover:text-accent"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d={ICON_PATHS.chevronRight[0]}
                />
              </svg>
            </Button>
          ))}
        </div>
        <div className="flex shrink-0 justify-center px-3 pb-3 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChoose('explore')}
            className="text-xs text-content-secondary hover:text-content"
          >
            {t('binDesigner.chooser.explore')}
          </Button>
        </div>
      </div>
    </div>
  );
}
