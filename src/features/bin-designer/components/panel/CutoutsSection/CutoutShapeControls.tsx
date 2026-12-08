import { NumberField, SliderInput } from '@/design-system';
/**
 * Shape-sizing controls: polygon side-count + across-flats, a trapezoid's end
 * widths and corner radius, and hardware presets (hex/Allen for polygons,
 * socket drives/diameters for circles). Insertion fit (clearance/chamfer)
 * lives in {@link CutoutFitControls}.
 *
 * Renders nothing for shapes without parametric sizing (rectangle/slot/path).
 */

import { useEffect, useRef, useState } from 'react';
import type { Cutout } from '@/features/bin-designer/types';
import {
  MIN_POLYGON_SIDES,
  MAX_POLYGON_SIDES,
  DEFAULT_POLYGON_SIDES,
} from '@/features/bin-designer/types';
import {
  polygonBoxFromAcrossFlats,
  acrossFlatsFromBox,
  maxAcrossFlats,
} from '@/shared/utils/cutoutPolygon';
import {
  resolveTrapezoidTaper,
  trapezoidEnds,
  trapezoidFromEnds,
  trapezoidMaxCornerRadius,
} from '@/shared/utils/cutoutTrapezoid';
import { resizeAroundCenter } from '@/shared/utils/cutoutResize';
import { useTranslation } from '@/i18n';
import { MeshCutoutInfo } from './MeshCutoutInfo';
import { resizeKeepingCenter } from './cutoutHelpers';
import { HEX_ACROSS_FLATS_PRESETS, CIRCLE_DIAMETER_PRESETS } from './cutoutShapePresets';
import { CutoutPresetChips } from './CutoutPresetChips';

const roundToHundredth = (mm: number): number => Math.round(mm * 100) / 100;

interface CutoutShapeControlsProps {
  readonly cutout: Cutout;
  readonly maxWidth: number;
  readonly maxDepth: number;
  readonly onUpdate: (patch: Partial<Cutout>) => void;
  readonly disabled?: boolean;
}

export function CutoutShapeControls({
  cutout,
  maxWidth,
  maxDepth,
  onUpdate,
  disabled = false,
}: CutoutShapeControlsProps) {
  const t = useTranslation();
  const sides = cutout.sides ?? DEFAULT_POLYGON_SIDES;

  // Briefly emphasize the size field when a hardware preset sets it, so the
  // change is noticed even when it's a small nudge.
  const [flashSize, setFlashSize] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (): void => {
    setFlashSize(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashSize(false), 900);
  };
  useEffect(() => () => (flashTimer.current ? clearTimeout(flashTimer.current) : undefined), []);

  /**
   * Apply a new across-flats value, preserving the regular-polygon aspect +
   * center. Clamped so the derived width can't exceed maxWidth (which would
   * otherwise distort the polygon when resizeKeepingCenter clips one axis).
   */
  const applyAcrossFlats = (acrossFlats: number, nextSides: number = sides): void => {
    const af = Math.min(acrossFlats, maxAcrossFlats(nextSides, maxWidth, maxDepth));
    const box = polygonBoxFromAcrossFlats(nextSides, af);
    const resized = resizeKeepingCenter(cutout, box.width, box.depth, maxWidth, maxDepth);
    onUpdate({ sides: nextSides, ...resized });
  };

  /** Apply a new circle diameter, preserving center. */
  const applyDiameter = (diameter: number): void => {
    const resized = resizeKeepingCenter(cutout, diameter, diameter, maxWidth, maxDepth);
    onUpdate(resized);
  };

  if (cutout.shape === 'polygon') {
    return (
      <div className="space-y-1.5">
        <NumberField
          label={t('binDesigner.cutouts.sides')}
          value={sides}
          onChange={(s) => {
            const next = Math.max(MIN_POLYGON_SIDES, Math.min(MAX_POLYGON_SIDES, Math.round(s)));
            applyAcrossFlats(acrossFlatsFromBox(next, cutout.depth), next);
          }}
          min={MIN_POLYGON_SIDES}
          max={MAX_POLYGON_SIDES}
          step={1}
          disabled={disabled}
        />
        <NumberField
          label={t('binDesigner.cutouts.acrossFlats')}
          value={acrossFlatsFromBox(sides, cutout.depth)}
          onChange={(af) => applyAcrossFlats(af)}
          min={2}
          max={maxAcrossFlats(sides, maxWidth, maxDepth)}
          step={0.5}
          unit="mm"
          info={t('binDesigner.cutouts.acrossFlatsInfo')}
          disabled={disabled}
          highlight={flashSize}
        />
        <CutoutPresetChips
          presets={HEX_ACROSS_FLATS_PRESETS}
          activeMm={acrossFlatsFromBox(sides, cutout.depth)}
          onPick={(mm) => {
            applyAcrossFlats(mm);
            flash();
          }}
          disabled={disabled}
        />
      </div>
    );
  }

  if (cutout.shape === 'trapezoid') {
    // Shown as the field rounds it, so a focus and a blur write nothing: an end
    // such as 12 × 0.6 is 7.199999999999999 in floating point.
    const ends = trapezoidEnds(cutout);
    const top = roundToHundredth(ends.top);
    const bottom = roundToHundredth(ends.bottom);
    // A typed width is a measurement of the tool, so the pocket keeps its
    // centre and may run off the board, as the W field does.
    const applyEnds = (nextTop: number, nextBottom: number): void => {
      const { width, taper } = trapezoidFromEnds(nextTop, nextBottom);
      if (
        Math.abs(width - cutout.width) < 1e-9 &&
        Math.abs(taper - resolveTrapezoidTaper(cutout.taper)) < 1e-9
      ) {
        return;
      }
      onUpdate({ taper, ...resizeAroundCenter(cutout, { width }) });
    };
    return (
      <div className="space-y-1.5">
        <NumberField
          label={t('binDesigner.cutouts.topWidth')}
          value={top}
          onChange={(next) => applyEnds(next, ends.bottom)}
          min={1}
          max={maxWidth}
          softMax
          step={0.5}
          unit="mm"
          disabled={disabled}
        />
        <NumberField
          label={t('binDesigner.cutouts.bottomWidth')}
          value={bottom}
          onChange={(next) => applyEnds(ends.top, next)}
          min={1}
          max={maxWidth}
          softMax
          step={0.5}
          unit="mm"
          disabled={disabled}
        />
        <SliderInput
          label={t('binDesigner.cutouts.cornerRadius')}
          value={cutout.cornerRadius}
          onChange={(cornerRadius) => onUpdate({ cornerRadius })}
          min={0}
          max={trapezoidMaxCornerRadius(cutout)}
          step={0.5}
          unit="mm"
          disabled={disabled}
        />
      </div>
    );
  }

  if (cutout.shape === 'mesh') {
    return <MeshCutoutInfo cutout={cutout} disabled={disabled} />;
  }

  if (cutout.shape === 'circle') {
    return (
      <CutoutPresetChips
        presets={CIRCLE_DIAMETER_PRESETS}
        activeMm={cutout.width}
        onPick={applyDiameter}
        disabled={disabled}
      />
    );
  }

  return null;
}
