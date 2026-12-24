/**
 * Exact width and depth of one compartment. A typed size
 * moves the walls it shares with other compartments, so a
 * pocket can be 23 mm whatever the grid pitch is.
 */

import { useId, useMemo } from 'react';
import { useTranslation } from '@/i18n';
import { Stepper } from '@/design-system';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { CompartmentConfig } from '@/features/bin-designer/types';
import { compartmentCavityExact } from '@/features/bin-designer/utils/compartmentDimensions';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import type { DividedInterior } from '@/shared/utils/compartmentCavities';
import {
  planCompartmentResize,
  resizedDividerOverrides,
  type CompartmentResizePlan,
  type ResizeAxis,
  type ResizeWall,
} from '@/features/bin-designer/utils/compartmentResize';
import { SHIFT_UI_STEP_MM } from '@/features/bin-designer/utils/dividerAngle';

export interface BentoCompartmentSizeControlsProps {
  readonly config: CompartmentConfig;
  readonly compartmentId: number;
  readonly interior: DividedInterior;
  /** The only walls that may move. */
  readonly walls: readonly ResizeWall[];
  readonly axes?: readonly ResizeAxis[];
  /** Why a size can't change, in place of the note for Bento. The keyboard can be led to it. */
  readonly lockedNote?: (axis: ResizeAxis) => string;
}

const BOTH_AXES: readonly ResizeAxis[] = ['width', 'depth'];

export function BentoCompartmentSizeControls({
  config,
  compartmentId,
  interior,
  walls,
  axes = BOTH_AXES,
  lockedNote,
}: BentoCompartmentSizeControlsProps) {
  const t = useTranslation();
  const setDividerOverrides = useDesignerStore((s) => s.setDividerOverrides);
  const idBase = useId();

  const cavity = compartmentCavityExact(config, compartmentId, interior);
  const plans = useMemo(
    () => ({
      width: planCompartmentResize(config, compartmentId, 'width', interior, walls),
      depth: planCompartmentResize(config, compartmentId, 'depth', interior, walls),
    }),
    [config, compartmentId, interior, walls]
  );

  if (!cavity) return null;

  const commit = (axis: ResizeAxis, plan: CompartmentResizePlan, targetMm: number): void => {
    const { params } = useDesignerStore.getState();
    const sizeOf = (compartments: CompartmentConfig): number => {
      const divided = dividedInterior({ ...params, compartments });
      return compartmentCavityExact(compartments, compartmentId, divided)?.[axis] ?? targetMm;
    };
    setDividerOverrides(resizedDividerOverrides(config, plan, targetMm, sizeOf));
  };

  const locked = axes.filter((axis) => !plans[axis]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-2 gap-2">
        {axes.map((axis) => {
          const plan = plans[axis];
          const label = t(
            axis === 'width' ? 'binDesigner.bento.widthField' : 'binDesigner.bento.depthField'
          );
          const current = Math.round((axis === 'width' ? cavity.width : cavity.depth) * 10) / 10;
          return (
            <label
              key={axis}
              htmlFor={`${idBase}-${axis}`}
              data-help-focus={plan ? '' : undefined}
              className="flex flex-col gap-0.5 text-micro text-content-tertiary"
            >
              {label}
              <Stepper
                id={`${idBase}-${axis}`}
                value={current}
                syncKey={compartmentId}
                onChange={(next: number) => {
                  if (plan) commit(axis, plan, next);
                }}
                onStep={(delta: number) => {
                  if (plan) commit(axis, plan, plan.currentMm + delta * SHIFT_UI_STEP_MM);
                }}
                min={plan ? Math.ceil(plan.minMm * 10) / 10 : current}
                max={plan ? Math.floor(plan.maxMm * 10) / 10 : current}
                step={SHIFT_UI_STEP_MM}
                size="sm"
                disabled={!plan}
                aria-label={label}
              />
            </label>
          );
        })}
      </div>
      {locked.length > 0 && (
        <p
          {...(lockedNote ? { 'data-help-focus': '', tabIndex: -1 } : {})}
          className="text-micro leading-relaxed text-content-tertiary outline-none"
        >
          {lockedNote
            ? [...new Set(locked.map(lockedNote))].join(' ')
            : t('binDesigner.bento.sizeLockedHint')}
        </p>
      )}
    </div>
  );
}
