/**
 * Global height control for interior compartment dividers.
 *
 * Mirrors the slotted-piece height control: a single stepper that toggles
 * between 'auto' (full interior height) and a numeric millimeter value.
 * A numeric value produces partial-height dividers that rise from the floor
 * and stop short of the rim. Effect is visible in the live 3D preview only
 * (the 2D grid editor is top-down).
 *
 * Uses `commitMode="deferred"` so holding/clicking the stepper batches into a
 * single regeneration — a partial height forces the heavier additive
 * divider-wall path, so per-tick regen would be costly.
 */

import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { Stepper } from '@/design-system';
import { FieldLabel, Hint } from '../panel/shared';
import { FeatureToggle } from '@/features/bin-designer/components/panel/FeatureToggle';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import {
  commitDividerHeight,
  dividerHeightRange,
} from '@/features/bin-designer/utils/dividerHeightRange';
import { useTranslation } from '@/i18n';
import { useResponsive } from '@/shared/hooks/useResponsive';

export function DividerHeightControl() {
  const t = useTranslation();
  const { isMobile } = useResponsive();
  const stepperSize = isMobile ? 'lg' : 'md';

  const { params, setCompartmentDividerHeight } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      setCompartmentDividerHeight: s.setCompartmentDividerHeight,
    }))
  );

  const stackingLip = params.base.stackingLip;
  const dividerHeight = params.compartments.dividerHeight;

  const range = useMemo(() => dividerHeightRange(params), [params]);
  const autoRounded = Math.round(range.auto * 10) / 10;

  const isAuto = dividerHeight === undefined || dividerHeight === 'auto';
  const currentValue = resolveCompartmentDividerHeight(dividerHeight, range.auto, range.aboveAuto);

  return (
    <div>
      <FieldLabel>{t('binDesigner.dividerHeight')}</FieldLabel>
      <FeatureToggle
        label={t('binDesigner.dividerAutoHeight')}
        checked={isAuto}
        onChange={() =>
          setCompartmentDividerHeight(
            isAuto ? Math.min(range.max, Math.floor(range.auto * 10) / 10) : 'auto'
          )
        }
      />
      <Stepper
        value={currentValue}
        displayValue={
          isAuto ? `${t('binDesigner.dividerAutoHeight')} (${autoRounded}mm)` : undefined
        }
        onChange={(v) => setCompartmentDividerHeight(commitDividerHeight(v, range))}
        onStep={(delta) => {
          if (isAuto && delta > 0 && !range.aboveAuto) return;
          const base = isAuto ? range.auto : currentValue;
          setCompartmentDividerHeight(commitDividerHeight(base + delta, range));
        }}
        min={range.min}
        max={range.max}
        step={1}
        size={stepperSize}
        commitMode="deferred"
        fullWidth
        aria-label={t('binDesigner.dividerHeight')}
      />
      {isAuto && stackingLip && (
        <div className="mt-1">
          <Hint info={t('binDesigner.dividerHeightLipCeiling')}>
            {t('binDesigner.dividerHeightLipCeilingShort')}
          </Hint>
        </div>
      )}
    </div>
  );
}
