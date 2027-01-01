import { useId } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useFirstFileStep } from './useFirstFileStep';

/** Tells a person with a plan and no download yet that the app makes the print files. */
export function FirstFileStep() {
  const t = useTranslation();
  const titleId = useId();
  const { visible, openExport, dismiss } = useFirstFileStep();
  if (!visible) return null;

  return (
    <section
      aria-labelledby={titleId}
      className="absolute bottom-4 right-4 z-30 w-80 max-w-[calc(100%-2rem)] space-y-3 rounded-xl border border-stroke-subtle bg-surface-elevated p-4 shadow-lg animate-slide-up"
    >
      <div className="space-y-1">
        <h2 id={titleId} className="text-sm font-semibold text-balance text-content">
          {t('firstFileStep.title')}
        </h2>
        <p className="text-xs leading-relaxed text-pretty text-content-secondary">
          {t('firstFileStep.message')}
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={dismiss}>
          {t('firstFileStep.dismiss')}
        </Button>
        <Button type="button" variant="primary" onClick={openExport}>
          {t('firstFileStep.action')}
        </Button>
      </div>
    </section>
  );
}
