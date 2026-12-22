import { useSyncExternalStore } from 'react';
import { useSettingsStore } from '@/core/store';
import { Button, IconButton, cn } from '@/design-system';
import { XIcon } from '@/design-system/Icon';
import { useTranslation } from '@/i18n';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { loadRegistry, subscribeToRegistry } from '@/features/bin-designer/store/customBinRegistry';
import {
  COPY_SETTINGS_HINT_ID,
  dismissCopySettingsHint,
} from '@/features/bin-designer/utils/copySettingsHint';

const MIN_BINS = 3;

const hasEnoughBins = (): boolean =>
  loadRegistry().filter((ref) => ref.kind === undefined || ref.kind === 'bin').length >= MIN_BINS;

interface CopySettingsHintProps {
  readonly onCopy: () => void;
  /** The edge of the button that the card lines up with, so it stays on the screen. */
  readonly align: 'start' | 'end';
}

function HintCard({ onCopy, align }: CopySettingsHintProps) {
  const t = useTranslation();
  const enough = useSyncExternalStore(subscribeToRegistry, hasEnoughBins);
  if (!enough) return null;
  return (
    <div
      role="status"
      className={cn(
        'absolute top-full z-40 mt-2 w-72 rounded-lg border border-info/40 bg-surface-elevated p-3 text-left shadow-lg',
        align === 'end' ? 'right-0' : 'left-0'
      )}
    >
      <div className="flex items-start gap-2">
        <p className="flex-1 text-xs leading-snug text-content-secondary">
          {t('binDesigner.settingsSync.hint')}
        </p>
        <IconButton
          variant="ghost"
          size="sm"
          touchTarget={false}
          className="-mr-1 -mt-1 flex-shrink-0"
          onClick={dismissCopySettingsHint}
          aria-label={t('common.dismiss')}
        >
          <XIcon size="sm" />
        </IconButton>
      </div>
      <Button variant="secondary" size="sm" className="mt-2" onClick={onCopy}>
        {t('binDesigner.settingsSync.action')}
      </Button>
    </div>
  );
}

/** Floats under the button, so it moves no control while the maker edits. */
export function CopySettingsHint({ onCopy, align }: CopySettingsHintProps) {
  const dismissed = useSettingsStore((s) =>
    s.settings.dismissedHints.includes(COPY_SETTINGS_HINT_ID)
  );
  const edited = useDesignerStore((s) => s.history.past.length > 0);
  return dismissed || !edited ? null : <HintCard onCopy={onCopy} align={align} />;
}
