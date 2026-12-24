import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore } from '@/core/store';
import { PRINT_SETTINGS_CONSTRAINTS } from '@/shared/printSettings';
import { withPriceRules } from '@/shared/printSettings/priceChange';
import { SettingsRow } from '@/shared/components/SettingsRow';
import { Stepper } from '@/design-system';
import { clamp } from '@/shared/utils/math';
import { useTranslation } from '@/i18n';
import { SettingSection } from '../../components/SettingSection/SettingSection';
import { AppSplitModeControl } from '@/shared/components/AppSplitModeControl';
import { useCostFormat } from '@/shared/hooks/useCostFormat';
import { CurrencyField } from './CurrencyField';

type NumericPrintKey =
  | 'filamentCostPerKg'
  | 'layerHeightMm'
  | 'infillPercent'
  | 'nozzleSizeMm'
  | 'maxPrintHeightMm';

interface PrintFieldConfig {
  key: NumericPrintKey;
  labelKey: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  decimals: number;
  /** A price in some currencies runs to six digits, more than the default box holds. */
  wide?: boolean;
  infoKey?: string;
}

const PRINT_FIELDS: PrintFieldConfig[] = [
  {
    key: 'filamentCostPerKg',
    labelKey: 'settings.filamentCostPerKg',
    unit: '/kg',
    min: PRINT_SETTINGS_CONSTRAINTS.COST_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.COST_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.COST_STEP,
    decimals: 0,
    wide: true,
    infoKey: 'settings.filamentCostPerKgInfo',
  },
  {
    key: 'layerHeightMm',
    labelKey: 'settings.printLayerHeight',
    unit: 'mm',
    min: PRINT_SETTINGS_CONSTRAINTS.LAYER_HEIGHT_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.LAYER_HEIGHT_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.LAYER_HEIGHT_STEP,
    decimals: 2,
  },
  {
    key: 'infillPercent',
    labelKey: 'settings.infillPercent',
    unit: '%',
    min: PRINT_SETTINGS_CONSTRAINTS.INFILL_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.INFILL_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.INFILL_STEP,
    decimals: 0,
  },
  {
    key: 'nozzleSizeMm',
    labelKey: 'settings.nozzleSize',
    unit: 'mm',
    min: PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_STEP,
    decimals: 1,
  },
  {
    key: 'maxPrintHeightMm',
    labelKey: 'baseplate.maxPrintHeight',
    unit: 'mm',
    min: PRINT_SETTINGS_CONSTRAINTS.MAX_PRINT_HEIGHT_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.MAX_PRINT_HEIGHT_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.MAX_PRINT_HEIGHT_STEP,
    decimals: 0,
    infoKey: 'baseplate.maxPrintHeightTooltip',
  },
];

// Round to the field's precision before clamping so stepping fractional values
// (e.g. 0.08 + 0.04) doesn't accumulate floating-point drift.
const clampRound = (value: number, min: number, max: number, decimals: number): number => {
  const rounded = Number(value.toFixed(decimals));
  return clamp(rounded, min, max);
};

export function PrintTab() {
  const t = useTranslation();
  const cost = useCostFormat();

  const { printSettings, updateSetting } = useSettingsStore(
    useShallow((state) => ({
      printSettings: state.settings.printSettings,
      updateSetting: state.updateSetting,
    }))
  );

  const setPrintValue = (key: NumericPrintKey, value: number) => {
    updateSetting('printSettings', withPriceRules(printSettings, { [key]: value }, cost.currency));
  };

  const setCurrency = (currency: string | null) => {
    updateSetting('printSettings', withPriceRules(printSettings, { currency }, cost.currency));
  };

  return (
    <div className="space-y-6">
      <SettingSection
        id="print-estimates"
        title={t('settings.printEstimates')}
        hint={t('settings.printEstimatesHint')}
        resetKeys={['printSettings']}
      >
        <div className="space-y-3 text-xs text-content-secondary">
          <SettingsRow label={t('settings.currency')}>
            <CurrencyField value={printSettings.currency} onChange={setCurrency} />
          </SettingsRow>
          {PRINT_FIELDS.map((field) => {
            const value = field.key === 'filamentCostPerKg' ? cost.perKg : printSettings[field.key];
            const unit =
              field.key === 'filamentCostPerKg' ? `${cost.sign}${field.unit}` : field.unit;
            return (
              <SettingsRow
                key={field.key}
                label={t(field.labelKey)}
                info={field.infoKey === undefined ? undefined : t(field.infoKey)}
                unit={unit}
              >
                <div className={field.wide ? 'w-28' : undefined}>
                  <Stepper
                    size="sm"
                    fullWidth={field.wide}
                    commitRetyped={
                      field.key === 'filamentCostPerKg' && printSettings.filamentCostPerKg === null
                    }
                    value={value}
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    inputDecimals={field.decimals}
                    onChange={(next) =>
                      setPrintValue(
                        field.key,
                        clampRound(next, field.min, field.max, field.decimals)
                      )
                    }
                    onStep={(delta) =>
                      setPrintValue(
                        field.key,
                        clampRound(value + delta * field.step, field.min, field.max, field.decimals)
                      )
                    }
                    aria-label={t(field.labelKey)}
                  />
                </div>
              </SettingsRow>
            );
          })}
        </div>
      </SettingSection>

      <SettingSection
        id="print-splitting"
        title={t('settings.splitting')}
        hint={t('splitMode.appHint')}
        resetKeys={['splitMode']}
      >
        <AppSplitModeControl withHint={false} />
      </SettingSection>
    </div>
  );
}
