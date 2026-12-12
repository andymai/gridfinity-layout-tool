import { SettingsRow } from '@/shared/components/SettingsRow';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import { DeferredNumberInput } from '@/shared/components/DeferredNumberInput';
import { GridUnitInput } from '@/shared/components/GridUnitInput';
import { useTranslation } from '@/i18n';
import { UNITS_TARGET } from '../../../search/controlAvailability';
import { DESIGNER_GRID_UNIT_MM_MAX, DESIGNER_GRID_UNIT_MM_MIN, useUnitsFold } from './useUnitsFold';

export function UnitsFold() {
  const t = useTranslation();
  const units = useUnitsFold();

  return (
    <MoreDisclosure
      label={t('binDesigner.units.heading')}
      summary={units.summary}
      nonDefault={units.nonStandard}
    >
      <div className="space-y-2" data-help-target={UNITS_TARGET}>
        <SettingsRow
          label={t('binDesigner.gridUnit')}
          info={t('binDesigner.gridUnitTooltip')}
          unit="mm"
        >
          <GridUnitInput
            x={units.gridUnitMm}
            y={units.gridUnitMmY}
            onChange={units.handleGridUnitChange}
            variant="compact"
            min={DESIGNER_GRID_UNIT_MM_MIN}
            max={DESIGNER_GRID_UNIT_MM_MAX}
          />
        </SettingsRow>
        <SettingsRow
          label={t('binDesigner.heightUnit')}
          info={t('binDesigner.heightUnitTooltip')}
          unit="mm"
        >
          <DeferredNumberInput
            value={units.heightUnitMm}
            onChange={units.handleHeightUnitChange}
            min={1}
            max={50}
            className="input w-14 py-0.5 px-1 text-xs text-right"
            aria-label={t('binDesigner.heightUnit')}
          />
        </SettingsRow>
      </div>
    </MoreDisclosure>
  );
}
