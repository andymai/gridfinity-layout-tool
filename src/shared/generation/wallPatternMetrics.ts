/**
 * Re-exports wall-pattern element metrics for cross-feature use.
 *
 * The pattern calculators live in features/generation and are deliberately
 * brepjs-free, so the designer can ask them how large an element is without
 * pulling the WASM kernel into the main bundle. This barrel keeps that a
 * single import rather than a cross-feature boundary violation.
 */

import {
  getPatternCalculator,
  isStampCalculator,
} from '@/features/generation/worker/generators/patterns';
import type { WallPatternType } from '@/shared/types/bin';

/** Element sizing needed to predict whether a pattern fits a given surface. */
export interface WallPatternElementMetrics {
  /** Minimum band height (mm) that fits one row of elements. */
  readonly minPatternHeight: number;
  /** Bounding radius of a single element (mm). */
  readonly shapeRadius: number;
}

export function wallPatternElementMetrics(
  pattern: WallPatternType,
  binHeightUnits: number,
  scale: number,
  webThickness?: number
): WallPatternElementMetrics {
  const calculator = getPatternCalculator(pattern, binHeightUnits, scale, webThickness);
  return {
    minPatternHeight: calculator.getMinPatternHeight(),
    shapeRadius: calculator.getShapeRadius(),
  };
}

export interface StampPatternOpening {
  readonly areaMm2: number;
  /** Length of the edges round all its elements (mm). */
  readonly edgeMm: number;
}

const NO_STAMPS: StampPatternOpening = { areaMm2: 0, edgeMm: 0 };

/**
 * What a stamp pattern actually removes from a `fillW × fillH` box.
 *
 * Exact rather than fractional: it places the real element centres and sums
 * their areas. That matters on a SMALL box — a bin floor's per-foot window is
 * only ~33mm across, and a fraction-of-area model over-reports it by ~3x
 * because it ignores the margin the calculator leaves at every edge. Over a
 * long wall band the same margin is noise, which is why the wall estimate can
 * still use a fraction.
 *
 * Nothing for wrapped-lattice (kumiko) patterns, which have no stamped
 * element to count and never tile a bounded box.
 */
export function stampPatternOpening(
  pattern: WallPatternType,
  binHeightUnits: number,
  scale: number,
  fillW: number,
  fillH: number,
  webThickness?: number
): StampPatternOpening {
  if (fillW <= 0 || fillH <= 0) return NO_STAMPS;
  const calculator = getPatternCalculator(pattern, binHeightUnits, scale, webThickness);
  if (!isStampCalculator(calculator)) return NO_STAMPS;

  const count = calculator.calculateCenters({ fillW, fillH }).length;
  if (count === 0) return NO_STAMPS;

  const shape = calculator.getShapeDescriptor({ fillW, fillH });
  const elementArea =
    shape.kind === 'polygon'
      ? 0.5 * shape.sides * shape.radius ** 2 * Math.sin((2 * Math.PI) / shape.sides)
      : // Rounded corners: four quarter-circles replace four square corners, so
        // the rectangle loses (4 - pi) * r². Slots always carry a non-zero
        // radius, so dropping this term would over-report every slot.
        shape.width * shape.height - (4 - Math.PI) * shape.cornerRadius ** 2;
  const elementEdge =
    shape.kind === 'polygon'
      ? 2 * shape.sides * shape.radius * Math.sin(Math.PI / shape.sides)
      : 2 * (shape.width + shape.height) - (8 - 2 * Math.PI) * shape.cornerRadius;
  return { areaMm2: count * Math.max(0, elementArea), edgeMm: count * Math.max(0, elementEdge) };
}

export const stampPatternOpenArea = (...args: Parameters<typeof stampPatternOpening>): number =>
  stampPatternOpening(...args).areaMm2;
