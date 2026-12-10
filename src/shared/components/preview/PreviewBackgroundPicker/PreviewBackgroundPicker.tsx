import { useState } from 'react';
import { useSettingsStore } from '@/core/store';
import { useTranslation } from '@/i18n';
import { Input, cn } from '@/design-system';
import { PipetteIcon } from '@/design-system/Icon';
import { THREE_COLORS } from '@/shared/hooks/useThemeEffect';
import {
  PREVIEW_BACKGROUND_PRESETS,
  isPreviewBackground,
  parsePreviewBackgroundHex,
} from '@/shared/utils/previewBackground';
import { PreviewColorPicker } from '../PreviewColorPicker';
import { displayedThemeBackdrop } from '../previewPalette';
import { usePreviewBackgroundSwatch } from '../usePreviewBackgroundSwatch';

function presetOptions() {
  const light = displayedThemeBackdrop(THREE_COLORS.light);
  const dark = displayedThemeBackdrop(THREE_COLORS.dark);
  const themeFill = `linear-gradient(135deg, ${light} 50%, ${dark} 50%)`;
  return PREVIEW_BACKGROUND_PRESETS.map((preset) => ({
    color: preset.value,
    nameKey: preset.nameKey,
    fill: preset.value === 'theme' ? themeFill : undefined,
  }));
}

interface PreviewBackgroundPickerProps {
  /** The Settings section titles itself; the preview popovers need the heading. */
  readonly showTitle?: boolean;
  readonly className?: string;
}

/** Presets and a custom color for the designer and baseplate 3D preview backdrop. */
export function PreviewBackgroundPicker({
  showTitle = true,
  className,
}: PreviewBackgroundPickerProps) {
  const t = useTranslation();
  const background = useSettingsStore((s) => s.settings.previewBackground);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const pickerValue = usePreviewBackgroundSwatch();
  const [draft, setDraft] = useState<string | null>(null);
  const [hexError, setHexError] = useState(false);

  const shownHex = background === 'theme' ? '' : background;

  const select = (value: string) => {
    if (!isPreviewBackground(value)) return;
    updateSetting('previewBackground', value);
    setDraft(null);
    setHexError(false);
  };

  const commitDraft = () => {
    if (draft === null) return;
    if (draft.trim() === '') {
      setDraft(null);
      setHexError(false);
      return;
    }
    const value = parsePreviewBackgroundHex(draft);
    if (!value) {
      setHexError(true);
      return;
    }
    updateSetting('previewBackground', value);
    setDraft(null);
    setHexError(false);
  };

  return (
    <div className={cn('space-y-2', className)}>
      {showTitle && (
        <p className="text-label font-medium text-content-secondary">
          {t('previewBackground.title')}
        </p>
      )}
      <div role="listbox" aria-label={t('previewBackground.options')}>
        <PreviewColorPicker
          colors={presetOptions()}
          previewColor={background}
          onColorSelect={select}
        />
      </div>
      <div className="flex items-stretch gap-1.5">
        <div className="flex-1">
          <Input
            size="sm"
            value={draft ?? shownHex}
            onChange={(e) => {
              setDraft(e.target.value);
              setHexError(false);
            }}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitDraft();
            }}
            error={hexError}
            aria-label={t('previewBackground.hex')}
            placeholder="#3d5a80" // eslint-disable-line i18next/no-literal-string -- hex format placeholder, not translatable
          />
        </div>
        <label
          className="relative flex w-7 cursor-pointer items-center justify-center rounded-md border border-stroke-subtle/60 transition-colors hover:border-stroke focus-within:border-accent focus-within:ring-2 focus-within:ring-accent"
          style={{ backgroundColor: pickerValue }}
          title={t('previewBackground.custom')}
        >
          <PipetteIcon
            size="sm"
            className="pointer-events-none text-white mix-blend-difference drop-shadow-[0_0_2px_rgba(0,0,0,0.6)]"
          />
          <input
            type="color"
            value={pickerValue}
            onChange={(e) => select(e.target.value)}
            aria-label={t('previewBackground.custom')}
            className="sr-only"
          />
        </label>
      </div>
      {hexError && <p className="text-micro text-error">{t('previewBackground.hexInvalid')}</p>}
    </div>
  );
}
