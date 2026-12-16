/**
 * Bin parameter validation utilities.
 *
 * Validates all BinParams fields against Gridfinity constraints.
 */

import type { Result } from '@/core/result';
import { ok, err } from '@/core/result';
import type { BinParams, Cutout } from '../types';
import { isEffectiveTile, isSocketlessBase } from '../types/base';
import {
  DESIGNER_CONSTRAINTS,
  GRIDFINITY,
  WALL_THICKNESS_OPTIONS,
  fitsFootprint,
  fitsPatternSize,
  hasPatternSizeLimit,
  minHeightUnits,
} from '../constants';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import { cavityHeightMm } from './interiorDimensions';
import { tooNarrowForFeet } from '@/shared/generation/socketCellPlan';
import { isPartialMask } from '@/shared/utils/cellMask';
import { compartmentsCanBeBuilt } from '@/shared/utils/compartmentCavities';
import { cutoutDepthFrame, isThroughCut, maxPocketDepthMm } from '@/shared/utils/cutoutDepth';
import { collarHeightMm } from '@/shared/utils/labelTabPlan';
import { computeInteriorHeight } from '@/shared/utils/scoopCalculations';
import { isSlottedBody } from '@/shared/utils/slotFreeWalls';
import { isLiteFloorOpen } from '@/shared/utils/slotMath';
import { HEIGHT_UNIT_STEP } from '@/core/types';
import { baseWallHeight } from '@/shared/printSettings/gridfinityGeometry';

/** Tolerance for floating-point step comparisons */
const EPSILON = 1e-10;

/** Check if a value is a valid multiple of step, accounting for float precision */
function isValidStep(value: number, step: number): boolean {
  const remainder = Math.abs(value % step);
  return remainder < EPSILON || Math.abs(remainder - step) < EPSILON;
}

/** Check if a value matches one of the allowed wall thickness options */
function isValidThickness(value: number): boolean {
  return WALL_THICKNESS_OPTIONS.some((opt) => Math.abs(opt - value) < EPSILON);
}

/** Designer-specific validation error */
export interface DesignerValidationError {
  readonly code: string;
  readonly message: string;
  readonly field?: string;
}

/**
 * Validates all bin parameters against constraints.
 * Returns the params if valid, or an error describing the first violation.
 */
export function validateBinParams(params: BinParams): Result<BinParams, DesignerValidationError> {
  const { MIN_DIMENSION, MAX_DIMENSION, MAX_HEIGHT } = DESIGNER_CONSTRAINTS;
  const MIN_HEIGHT = minHeightUnits(params.base, params.heightUnitMm);

  // Dimension range checks
  if (params.width < MIN_DIMENSION || params.width > MAX_DIMENSION) {
    return err({
      code: 'DIMENSION_OUT_OF_RANGE',
      message: `Width must be between ${MIN_DIMENSION} and ${MAX_DIMENSION} units`,
      field: 'width',
    });
  }
  if (params.depth < MIN_DIMENSION || params.depth > MAX_DIMENSION) {
    return err({
      code: 'DIMENSION_OUT_OF_RANGE',
      message: `Depth must be between ${MIN_DIMENSION} and ${MAX_DIMENSION} units`,
      field: 'depth',
    });
  }
  if (!fitsFootprint(params.width, params.depth)) {
    return err({
      code: 'FOOTPRINT_TOO_LARGE',
      message: `Width × depth must be at most ${DESIGNER_CONSTRAINTS.MAX_FOOTPRINT} square units`,
      field: 'width',
    });
  }
  if (hasPatternSizeLimit(params) && !fitsPatternSize(params.width, params.depth)) {
    return err({
      code: 'PATTERN_SIZE_LIMIT',
      message: `A wall pattern, floor pattern or custom shape needs width and depth of at most ${DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION} units`,
      field: 'width',
    });
  }
  if (params.height < MIN_HEIGHT || params.height > MAX_HEIGHT) {
    return err({
      code: 'DIMENSION_OUT_OF_RANGE',
      message: `Height must be between ${MIN_HEIGHT} and ${MAX_HEIGHT} units`,
      field: 'height',
    });
  }

  // Dimension step check (0.5 increments for width/depth, tolerance-based for float safety)
  if (!isValidStep(params.width, DESIGNER_CONSTRAINTS.DIMENSION_STEP)) {
    return err({
      code: 'INVALID_STEP',
      message: `Width must be in ${DESIGNER_CONSTRAINTS.DIMENSION_STEP} unit increments`,
      field: 'width',
    });
  }
  if (!isValidStep(params.depth, DESIGNER_CONSTRAINTS.DIMENSION_STEP)) {
    return err({
      code: 'INVALID_STEP',
      message: `Depth must be in ${DESIGNER_CONSTRAINTS.DIMENSION_STEP} unit increments`,
      field: 'depth',
    });
  }

  // Height is a free fractional value (e.g. a linked layout bin at 4.37u), but
  // must land on the 0.01u grid the layout snaps to. Divide-and-round instead
  // of float modulo, which is unreliable at a 0.01 step.
  const heightSteps = params.height / HEIGHT_UNIT_STEP;
  if (
    !Number.isFinite(params.height) ||
    Math.abs(heightSteps - Math.round(heightSteps)) > EPSILON
  ) {
    return err({
      code: 'INVALID_STEP',
      message: `Height must be in ${HEIGHT_UNIT_STEP} unit increments`,
      field: 'height',
    });
  }

  // Wall thickness check (must be a nozzle-size multiple)
  if (!isValidThickness(params.wallThickness)) {
    return err({
      code: 'WALL_THICKNESS_OUT_OF_RANGE',
      message: `Wall thickness must be one of: ${WALL_THICKNESS_OPTIONS.join(', ')}mm`,
      field: 'wallThickness',
    });
  }

  // Magnet dimension checks (only when magnet is enabled)
  if (params.base.style === 'magnet' || params.base.style === 'magnet_and_screw') {
    if (
      params.base.magnetDiameter < DESIGNER_CONSTRAINTS.MIN_MAGNET_DIAMETER ||
      params.base.magnetDiameter > DESIGNER_CONSTRAINTS.MAX_MAGNET_DIAMETER
    ) {
      return err({
        code: 'MAGNET_DIAMETER_OUT_OF_RANGE',
        message: `Magnet diameter must be between ${DESIGNER_CONSTRAINTS.MIN_MAGNET_DIAMETER}mm and ${DESIGNER_CONSTRAINTS.MAX_MAGNET_DIAMETER}mm`,
        field: 'base.magnetDiameter',
      });
    }
    if (
      params.base.magnetDepth < DESIGNER_CONSTRAINTS.MIN_MAGNET_HEIGHT ||
      params.base.magnetDepth > DESIGNER_CONSTRAINTS.MAX_MAGNET_HEIGHT
    ) {
      return err({
        code: 'MAGNET_HEIGHT_OUT_OF_RANGE',
        message: `Magnet height must be between ${DESIGNER_CONSTRAINTS.MIN_MAGNET_HEIGHT}mm and ${DESIGNER_CONSTRAINTS.MAX_MAGNET_HEIGHT}mm`,
        field: 'base.magnetDepth',
      });
    }
    if (!isValidStep(params.base.magnetDepth, DESIGNER_CONSTRAINTS.MAGNET_HEIGHT_STEP)) {
      return err({
        code: 'MAGNET_HEIGHT_INVALID_STEP',
        message: `Magnet depth must be in ${DESIGNER_CONSTRAINTS.MAGNET_HEIGHT_STEP}mm increments`,
        field: 'base.magnetDepth',
      });
    }
  }

  // Screw dimension check (only when screw is enabled)
  if (params.base.style === 'screw' || params.base.style === 'magnet_and_screw') {
    if (
      params.base.screwDiameter < DESIGNER_CONSTRAINTS.MIN_SCREW_DIAMETER ||
      params.base.screwDiameter > DESIGNER_CONSTRAINTS.MAX_SCREW_DIAMETER
    ) {
      return err({
        code: 'SCREW_DIAMETER_OUT_OF_RANGE',
        message: `Screw diameter must be between ${DESIGNER_CONSTRAINTS.MIN_SCREW_DIAMETER}mm and ${DESIGNER_CONSTRAINTS.MAX_SCREW_DIAMETER}mm`,
        field: 'base.screwDiameter',
      });
    }
  }

  // Compartment grid checks
  if (
    params.compartments.cols < DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_GRID ||
    params.compartments.cols > DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID
  ) {
    return err({
      code: 'COMPARTMENT_GRID_OUT_OF_RANGE',
      message: `Columns must be between ${DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_GRID} and ${DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID}`,
      field: 'compartments.cols',
    });
  }
  if (
    params.compartments.rows < DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_GRID ||
    params.compartments.rows > DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID
  ) {
    return err({
      code: 'COMPARTMENT_GRID_OUT_OF_RANGE',
      message: `Rows must be between ${DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_GRID} and ${DESIGNER_CONSTRAINTS.MAX_COMPARTMENT_GRID}`,
      field: 'compartments.rows',
    });
  }
  if (!isValidThickness(params.compartments.thickness)) {
    return err({
      code: 'COMPARTMENT_THICKNESS_OUT_OF_RANGE',
      message: `Divider thickness must be one of: ${WALL_THICKNESS_OPTIONS.join(', ')}mm`,
      field: 'compartments.thickness',
    });
  }
  if (params.compartments.cells.length !== params.compartments.cols * params.compartments.rows) {
    return err({
      code: 'COMPARTMENT_CELLS_MISMATCH',
      message: 'Compartment cells array length must equal cols × rows',
      field: 'compartments.cells',
    });
  }

  // Label tab validation
  if (params.label.enabled) {
    /* oxlint-disable @typescript-eslint/no-unnecessary-condition -- runtime guard for external data */
    if (
      params.label.support !== 'bracket' &&
      params.label.support !== 'solid' &&
      params.label.support !== 'fillet'
    ) {
      /* oxlint-enable @typescript-eslint/no-unnecessary-condition */
      return err({
        code: 'LABEL_TAB_SUPPORT_INVALID',
        message: 'Label tab support must be "bracket", "solid", or "fillet"',
        field: 'label.support',
      });
    }
    if (
      params.label.depth < DESIGNER_CONSTRAINTS.MIN_LABEL_TAB_DEPTH ||
      params.label.depth > DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_DEPTH
    ) {
      return err({
        code: 'LABEL_TAB_DEPTH_OUT_OF_RANGE',
        message: `Label tab depth must be between ${DESIGNER_CONSTRAINTS.MIN_LABEL_TAB_DEPTH}mm and ${DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_DEPTH}mm`,
        field: 'label.depth',
      });
    }
    if (
      params.label.width < DESIGNER_CONSTRAINTS.MIN_LABEL_TAB_WIDTH ||
      params.label.width > DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_WIDTH
    ) {
      return err({
        code: 'LABEL_TAB_WIDTH_OUT_OF_RANGE',
        message: `Label tab width must be between ${DESIGNER_CONSTRAINTS.MIN_LABEL_TAB_WIDTH}% and ${DESIGNER_CONSTRAINTS.MAX_LABEL_TAB_WIDTH}%`,
        field: 'label.width',
      });
    }
    if (
      params.label.alignment !== 'left' &&
      params.label.alignment !== 'center' &&
      // oxlint-disable-next-line @typescript-eslint/no-unnecessary-condition -- runtime guard for external data
      params.label.alignment !== 'right'
    ) {
      return err({
        code: 'LABEL_ALIGNMENT_INVALID',
        message: 'Label alignment must be "left", "center", or "right"',
        field: 'label.alignment',
      });
    }
  }

  // Compartment size validation (ensures grid cells aren't impossibly thin)
  if (params.compartments.cols > 1 || params.compartments.rows > 1) {
    const { innerW: innerWidth, innerD: innerDepth } = binDimensions(params);

    if (params.compartments.cols > 1) {
      const maxDividers = params.compartments.cols - 1;
      const totalDividerWidth = maxDividers * params.compartments.thickness;
      const cellWidth = (innerWidth - totalDividerWidth) / params.compartments.cols;
      if (cellWidth < DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE) {
        const maxCols = maxCompartmentsForInner(innerWidth, params.compartments.thickness);
        return err({
          code: 'COMPARTMENT_TOO_SMALL',
          message: cellSizeLimitMessage('columns', maxCols),
          field: 'compartments.cols',
        });
      }
    }
    if (params.compartments.rows > 1) {
      const maxDividers = params.compartments.rows - 1;
      const totalDividerDepth = maxDividers * params.compartments.thickness;
      const cellDepth = (innerDepth - totalDividerDepth) / params.compartments.rows;
      if (cellDepth < DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE) {
        const maxRows = maxCompartmentsForInner(innerDepth, params.compartments.thickness);
        return err({
          code: 'COMPARTMENT_TOO_SMALL',
          message: cellSizeLimitMessage('rows', maxRows),
          field: 'compartments.rows',
        });
      }
    }
  }

  return ok(params);
}

/**
 * Largest compartment count that keeps each cell ≥ `MIN_COMPARTMENT_SIZE` along
 * an inner span. Derived from `N*cell + (N-1)*thickness ≤ inner` with
 * `cell = MIN_COMPARTMENT_SIZE`, solved for N. Returns at least 1.
 */
export function maxCompartmentsForInner(innerMm: number, thicknessMm: number): number {
  const denom = DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE + thicknessMm;
  if (denom <= 0) return 1;
  return Math.max(1, Math.floor((innerMm + thicknessMm) / denom));
}

/**
 * Friendly cell-size error: "You've hit the cell-size limit (5mm minimum). At
 * this bin width you can fit up to N columns." — keeps the actionable bin-
 * size suggestion in a single sentence instead of leaning on the cells-would-
 * be-N.Nmm technical form.
 */
function cellSizeLimitMessage(axis: 'columns' | 'rows', maxCount: number): string {
  const dimension = axis === 'columns' ? 'bin width' : 'bin depth';
  return `You've hit the cell-size limit (${DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE}mm minimum). At this ${dimension} you can fit up to ${maxCount} ${axis}.`;
}

/** Result of computing minimum cell dimensions (in mm). */
export interface MinCellSize {
  readonly minCellW: number;
  readonly minCellD: number;
  /** Inner-cavity width (mm) excluding outer walls/tolerance. */
  readonly innerW: number;
  /** Inner-cavity depth (mm) excluding outer walls/tolerance. */
  readonly innerD: number;
}

/**
 * Computes the minimum individual cell dimensions (mm) for a compartment grid,
 * accounting for inner bin dimensions and divider thickness. Returns the inner
 * span too so callers needing the inverse — "how many compartments fit?" —
 * don't duplicate the inner-cavity formula.
 *
 * Used to determine if a grid configuration would produce degenerate geometry.
 */
export function computeMinCellSize(
  width: number,
  depth: number,
  wallThickness: number,
  cols: number,
  rows: number,
  dividerThickness: number,
  gridUnitMm: number = GRIDFINITY.GRID_SIZE,
  // Y-axis pitch for non-square grids; defaults to the X pitch (square).
  gridUnitMmY: number = gridUnitMm
): MinCellSize {
  const innerW = width * gridUnitMm - GRIDFINITY.TOLERANCE - 2 * wallThickness;
  const innerD = depth * gridUnitMmY - GRIDFINITY.TOLERANCE - 2 * wallThickness;

  const dividersW = cols > 1 ? (cols - 1) * dividerThickness : 0;
  const dividersD = rows > 1 ? (rows - 1) * dividerThickness : 0;

  const minCellW = (innerW - dividersW) / cols;
  const minCellD = (innerD - dividersD) / rows;

  return { minCellW, minCellD, innerW, innerD };
}

/**
 * Validates that compartment cell dimensions are large enough for viable geometry.
 * Returns ok(undefined) if valid, or an error describing the constraint violation.
 *
 * Used as a guard before split/grid/thickness operations and before mesh generation.
 */
export function validateCompartmentSizes(
  width: number,
  depth: number,
  wallThickness: number,
  cols: number,
  rows: number,
  dividerThickness: number,
  gridUnitMm: number = GRIDFINITY.GRID_SIZE,
  // Y-axis pitch for non-square grids; defaults to the X pitch (square).
  gridUnitMmY: number = gridUnitMm
): Result<undefined, DesignerValidationError> {
  // Ahead of the range check because NaN fails every comparison: `NaN < 1` is
  // false, so a NaN would otherwise reach the grid builders, where a
  // fractional or NaN `cols * rows` throws RangeError from `new Array()`.
  if (!Number.isInteger(cols) || !Number.isInteger(rows)) {
    const axis = Number.isInteger(cols) ? 'rows' : 'columns';
    return err({
      code: 'COMPARTMENT_GRID_INVALID',
      message: `Compartment grid ${axis} must be a whole number.`,
      field: axis === 'columns' ? 'compartments.cols' : 'compartments.rows',
    });
  }
  if (cols < 1 || rows < 1) {
    return err({
      code: 'COMPARTMENT_GRID_INVALID',
      message: 'Compartment grid must have at least 1 column and 1 row.',
      field: cols < 1 ? 'compartments.cols' : 'compartments.rows',
    });
  }
  if (cols <= 1 && rows <= 1) return ok(undefined);

  const { minCellW, minCellD, innerW, innerD } = computeMinCellSize(
    width,
    depth,
    wallThickness,
    cols,
    rows,
    dividerThickness,
    gridUnitMm,
    gridUnitMmY
  );

  if (cols > 1 && minCellW < DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE) {
    return err({
      code: 'COMPARTMENT_TOO_SMALL',
      message: cellSizeLimitMessage('columns', maxCompartmentsForInner(innerW, dividerThickness)),
      field: 'compartments.cols',
    });
  }

  if (rows > 1 && minCellD < DESIGNER_CONSTRAINTS.MIN_COMPARTMENT_SIZE) {
    return err({
      code: 'COMPARTMENT_TOO_SMALL',
      message: cellSizeLimitMessage('rows', maxCompartmentsForInner(innerD, dividerThickness)),
      field: 'compartments.rows',
    });
  }

  return ok(undefined);
}

/** The size check of {@link validateCompartmentSizes} for a whole design. */
export function validateParamsCompartments(
  params: Pick<
    BinParams,
    'width' | 'depth' | 'wallThickness' | 'compartments' | 'gridUnitMm' | 'gridUnitMmY'
  >
): Result<undefined, DesignerValidationError> {
  const { cols, rows, thickness } = params.compartments;
  return validateCompartmentSizes(
    params.width,
    params.depth,
    params.wallThickness,
    cols,
    rows,
    thickness,
    params.gridUnitMm,
    params.gridUnitMmY
  );
}

export type PlacedBuildProblem = 'compartments' | 'feet' | 'height';

/** A slotted or custom-shaped bin gets no fixed dividers, whatever grid it keeps. */
function asksForDividers(params: BinParams): boolean {
  return (
    !isSlottedBody(params) &&
    !isPartialMask(params.cellMask) &&
    new Set(params.compartments.cells).size > 1
  );
}

function losesPockets(params: BinParams): boolean {
  const deepest = maxPocketDepthMm(params);
  const { fillDepthMm, solidTopMm } = cutoutDepthFrame(params);
  const roomMm = (cutout: Cutout): number => {
    // An imprint may go on down into the feet.
    if (cutout.shape === 'mesh') return solidTopMm;
    return isThroughCut(cutout, params) ? fillDepthMm : deepest;
  };
  return params.cutouts.some(
    (cutout) => cutout.hidden !== true && cutout.shape !== 'text' && roomMm(cutout) <= 0
  );
}

/** Whether the floor slab takes up the wall, or stands above it and makes the part taller. */
function isFilledByFloor(params: BinParams): boolean {
  const { base } = params;
  // The designer offers a spacer down to MIN_BODY_WALL_MM.
  if (base.spacer && !isSocketlessBase(base.style)) return false;
  const roomMm = cavityHeightMm(params);
  // An open floor needs no room above it.
  return isLiteFloorOpen(params) ? roomMm < -EPSILON : roomMm <= EPSILON;
}

/**
 * Why a design cannot be built as a layout places it, or null. The worker throws
 * on a bin with no feet, and refuses neither of the others: it builds a bin with
 * no dividers, or a solid one, for small compartments, and for a low height one
 * taller than its place in the layout or without its pockets.
 */
export function placedBuildProblem(params: BinParams): PlacedBuildProblem | null {
  if (!isSocketlessBase(params.base.style) && tooNarrowForFeet(params)) return 'feet';
  if (isEffectiveTile(params.base)) return null;
  const wallMm = baseWallHeight(params.base, params.height * params.heightUnitMm);
  if (!params.base.solid) {
    const { innerW, innerD } = cutoutInterior(params);
    if (innerW <= 0 || innerD <= 0) return 'compartments';
    const interior = {
      innerW,
      innerD,
      interiorHeight: computeInteriorHeight(
        wallMm,
        params.base.stackingLip,
        GRIDFINITY.LIP_SMALL_TAPER
      ),
      collarHeight: collarHeightMm(params),
    };
    if (asksForDividers(params) && !compartmentsCanBeBuilt(params, interior)) return 'compartments';
  }
  const tooShort =
    wallMm < DESIGNER_CONSTRAINTS.MIN_BODY_WALL_MM ||
    (params.base.solid ? losesPockets(params) : isFilledByFloor(params));
  return tooShort ? 'height' : null;
}
