import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { SplitMode } from '@/shared/utils/splitPositions';

interface AppSplitModeControlProps {
  /** Show the one-line hint under the control. */
  readonly withHint?: boolean;
}

/**
 * The app-wide way a bin larger than the print bed is cut. Every surface that
 * offers it edits the same setting, so the print list, the export dialog and the
 * settings never disagree.
 */
export function AppSplitModeControl({ withHint = true }: AppSplitModeControlProps) {
  const t = useTranslation();
  const { splitMode, updateSetting } = useSettingsStore(
    useShallow((state) => ({
      splitMode: state.settings.splitMode,
      updateSetting: state.updateSetting,
    }))
  );
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-content-secondary">{t('splitMode.label')}</p>
      <SegmentedControl<SplitMode>
        size="sm"
        fullWidth
        aria-label={t('splitMode.label')}
        value={splitMode}
        onChange={(next) => updateSetting('splitMode', next)}
        options={[
          { value: 'equal', label: t('splitMode.equal') },
          { value: 'gridLines', label: t('splitMode.gridLines') },
        ]}
      />
      {withHint && <p className="text-label text-content-tertiary">{t('splitMode.appHint')}</p>}
    </div>
  );
}
