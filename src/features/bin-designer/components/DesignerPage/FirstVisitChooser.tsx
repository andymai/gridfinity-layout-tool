import { useEffect, useRef } from 'react';
import { Button, IconButton, XIcon } from '@/design-system';
import { useTranslation } from '@/i18n';

export type FirstVisitChoice =
  | 'layout'
  | 'bin'
  | 'baseplate'
  | 'pockets'
  | 'explore'
  | 'dismissed'
  | 'edited';

interface FirstVisitChooserProps {
  readonly onChoose: (choice: FirstVisitChoice) => void;
}

const CHOICES: readonly { readonly value: FirstVisitChoice; readonly labelKey: string }[] = [
  { value: 'layout', labelKey: 'binDesigner.chooser.layout' },
  { value: 'bin', labelKey: 'binDesigner.chooser.bin' },
  { value: 'baseplate', labelKey: 'binDesigner.chooser.baseplate' },
  { value: 'pockets', labelKey: 'binDesigner.chooser.pockets' },
  { value: 'explore', labelKey: 'binDesigner.chooser.explore' },
];

const TITLE_ID = 'designer-first-visit-chooser-title';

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
      if (e.key === 'Escape') {
        e.stopPropagation();
        onChoose('dismissed');
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [onChoose]);

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
      <div
        className="pointer-events-auto w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-stroke-subtle bg-surface-elevated shadow-lg animate-slide-up duration-200"
        role="dialog"
        aria-labelledby={TITLE_ID}
      >
        <div className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <h3 id={TITLE_ID} className="text-sm font-semibold text-content">
              {t('binDesigner.chooser.title')}
            </h3>
            <IconButton
              variant="ghost"
              size="sm"
              aria-label={t('common.close')}
              onClick={() => onChoose('dismissed')}
            >
              <XIcon size="xs" />
            </IconButton>
          </div>
          <div className="space-y-2">
            {CHOICES.map(({ value, labelKey }, i) => (
              <Button
                key={value}
                ref={i === 0 ? firstChoiceRef : undefined}
                type="button"
                variant="secondary"
                fullWidth
                onClick={() => onChoose(value)}
                className="justify-start px-3 py-2 text-xs"
              >
                {t(labelKey)}
              </Button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
