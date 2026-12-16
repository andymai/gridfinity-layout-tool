import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { CONSTRAINTS } from '@/core/constants';
import { PrintBedInput } from '@/shared/components/PrintBedInput';
import { PrinterPresetSelect } from '@/shared/components/PrinterPresetSelect';
import { SettingsRow } from '@/shared/components/SettingsRow';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog';
import { useDrawerSettings } from '@/shared/hooks/useDrawerSettings';
import { clampLayoutDefault, LAYOUT_DEFAULT_BOUNDS } from '@/shared/schema/layoutDefaultBounds';
import type { LayoutDefaultSetting } from '@/shared/schema/layoutDefaultBounds';
import { Button, Stepper } from '@/design-system';
import { useTranslation } from '@/i18n';
import { SettingSection } from '../../components/SettingSection/SettingSection';
import type { UserSettings } from '@/core/store/settings';

const {
  defaultDrawerWidth: width,
  defaultDrawerDepth: depth,
  defaultDrawerHeight: height,
  defaultLayerHeight: layer,
  defaultGridUnitMm: gridUnit,
} = LAYOUT_DEFAULT_BOUNDS;

const LAYOUT_DEFAULT_KEYS: (keyof UserSettings)[] = [
  'defaultDrawerWidth',
  'defaultDrawerDepth',
  'defaultDrawerHeight',
  'defaultLayerHeight',
  'defaultPrintBedSize',
  'defaultPrintBedDepth',
  'defaultGridUnitMm',
  'defaultHeightUnitMm',
];

export function DefaultsTab() {
  const t = useTranslation();
  const addToast = useToastStore((state) => state.addToast);
  const [showCopyConfirm, setShowCopyConfirm] = useState(false);

  const { settings, updateSetting, updateSettings } = useSettingsStore(
    useShallow((state) => ({
      settings: state.settings,
      updateSetting: state.updateSetting,
      updateSettings: state.updateSettings,
    }))
  );

  // Read current layout values for "Copy from current" feature
  const { drawer, gridUnitMm, heightUnitMm, printBedSize, printBedDepth, activeLayerHeight } =
    useDrawerSettings();
  const isSquareBed = printBedDepth === printBedSize;

  const handleCopyFromLayout = () => {
    updateSettings({
      defaultDrawerWidth: drawer.width,
      defaultDrawerDepth: drawer.depth,
      defaultDrawerHeight: drawer.height,
      defaultLayerHeight: activeLayerHeight,
      defaultPrintBedSize: printBedSize,
      defaultPrintBedDepth: isSquareBed ? undefined : printBedDepth,
      defaultGridUnitMm: gridUnitMm,
      defaultHeightUnitMm: heightUnitMm,
    });
    setShowCopyConfirm(false);
    addToast(t('settings.copiedFromLayout'), 'success');
  };

  const setDefault = (key: LayoutDefaultSetting, value: number) =>
    updateSetting(key, clampLayoutDefault(key, value));

  const setDefaultPrintBed = (w: number, d?: number) => {
    setDefault('defaultPrintBedSize', w);
    updateSetting(
      'defaultPrintBedDepth',
      d !== undefined ? clampLayoutDefault('defaultPrintBedDepth', d) : undefined
    );
  };

  return (
    <div className="space-y-6">
      <SettingSection
        id="layout-dimensions"
        title={t('settings.defaultPreferences')}
        hint={t('settings.defaultPreferencesHint')}
        resetKeys={LAYOUT_DEFAULT_KEYS}
      >
        <div className="space-y-3 text-xs text-content-secondary">
          {/* Width / Depth / Height in compact 3-column grid */}
          <div className="grid grid-cols-3 gap-1.5">
            <div>
              <label className="mb-1 block text-content-tertiary">{t('common.width')}</label>
              <Stepper
                value={settings.defaultDrawerWidth}
                onChange={(value) => setDefault('defaultDrawerWidth', value)}
                onStep={(delta) =>
                  setDefault('defaultDrawerWidth', settings.defaultDrawerWidth + delta * width.step)
                }
                min={width.min}
                max={width.max}
                step={width.step}
                size="sm"
                aria-label={t('common.width')}
              />
            </div>
            <div>
              <label className="mb-1 block text-content-tertiary">{t('common.depth')}</label>
              <Stepper
                value={settings.defaultDrawerDepth}
                onChange={(value) => setDefault('defaultDrawerDepth', value)}
                onStep={(delta) =>
                  setDefault('defaultDrawerDepth', settings.defaultDrawerDepth + delta * depth.step)
                }
                min={depth.min}
                max={depth.max}
                step={depth.step}
                size="sm"
                aria-label={t('common.depth')}
              />
            </div>
            <div>
              <label className="mb-1 block text-content-tertiary">{t('common.height')}</label>
              <Stepper
                value={settings.defaultDrawerHeight}
                onChange={(value) => setDefault('defaultDrawerHeight', value)}
                onStep={(delta) =>
                  setDefault('defaultDrawerHeight', settings.defaultDrawerHeight + delta)
                }
                min={height.min}
                max={height.max}
                size="sm"
                aria-label={t('common.height')}
              />
            </div>
          </div>

          {/* Layer Height / Print Bed / Grid Unit as SettingsRow */}
          <SettingsRow label={t('settings.defaultLayerHeight')} unit="u">
            <Stepper
              size="sm"
              value={settings.defaultLayerHeight}
              min={layer.min}
              max={layer.max}
              onChange={(value) => setDefault('defaultLayerHeight', value)}
              onStep={(delta) =>
                setDefault('defaultLayerHeight', settings.defaultLayerHeight + delta)
              }
              aria-label={t('settings.defaultLayerHeight')}
            />
          </SettingsRow>
          <SettingsRow label={t('printBedInput.printerLabel')} htmlFor="defaultPrinterPreset">
            <PrinterPresetSelect
              id="defaultPrinterPreset"
              width={settings.defaultPrintBedSize}
              depth={settings.defaultPrintBedDepth ?? settings.defaultPrintBedSize}
              onChange={setDefaultPrintBed}
              surface="defaults"
            />
          </SettingsRow>
          <SettingsRow
            label={t('settings.defaultPrintBedSize')}
            htmlFor="defaultPrintBed"
            unit="mm"
          >
            <PrintBedInput
              id="defaultPrintBed"
              width={settings.defaultPrintBedSize}
              depth={settings.defaultPrintBedDepth ?? settings.defaultPrintBedSize}
              onChange={setDefaultPrintBed}
              variant="compact"
            />
          </SettingsRow>
          <div>
            <SettingsRow label={t('settings.defaultGridUnit')} unit="mm">
              <Stepper
                size="sm"
                value={settings.defaultGridUnitMm}
                min={gridUnit.min}
                max={gridUnit.max}
                onChange={(value) => setDefault('defaultGridUnitMm', value)}
                onStep={(delta) =>
                  setDefault('defaultGridUnitMm', settings.defaultGridUnitMm + delta)
                }
                aria-label={t('settings.defaultGridUnit')}
              />
            </SettingsRow>
            <p className="mt-0.5 text-micro text-content-tertiary">
              {t('settings.gridfinityStandardMm', {
                value: CONSTRAINTS.GRID_UNIT_MM_DEFAULT,
              })}
            </p>
          </div>
        </div>

        {/* Copy from current layout */}
        <Button
          variant="ghost"
          fullWidth
          onClick={() => setShowCopyConfirm(true)}
          className="mt-4 rounded-lg border border-stroke-subtle bg-surface-elevated px-3 py-2 text-sm text-content-secondary hover:bg-surface-hover hover:text-content"
        >
          {t('settings.copyFromCurrentLayout')}
        </Button>
      </SettingSection>

      {/* Copy from current layout confirmation */}
      <ConfirmDialog
        isOpen={showCopyConfirm}
        title={t('settings.confirmCopyFromLayout.title')}
        message={t('settings.confirmCopyFromLayout.message', {
          width: drawer.width,
          depth: drawer.depth,
          height: drawer.height,
          layerHeight: activeLayerHeight,
          printBed: isSquareBed ? printBedSize : `${printBedSize}×${printBedDepth}`,
          gridUnit: gridUnitMm,
          heightUnit: heightUnitMm,
        })}
        confirmText={t('settings.confirmCopyFromLayout.confirm')}
        onConfirm={handleCopyFromLayout}
        onCancel={() => setShowCopyConfirm(false)}
      />
    </div>
  );
}
