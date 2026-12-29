import { BIN_STYLES } from '../types/base';
import { DESIGNER_CONSTRAINTS, fitsFootprint } from '@/features/bin-designer/constants/gridfinity';

/**
 * The translate function that the checks word their errors with. Declared
 * here, not taken from the app's i18n module, so the agent tools on the
 * server load these checks with no browser code.
 */
export type Translate = (key: string, vars?: Record<string, string | number>) => string;

/**
 * Result of bin params validation.
 */
export interface ValidateBinParamsResult {
  readonly valid: boolean;
  readonly errors: string[];
}

function sizesOverLimit(p: Record<string, unknown>, t: Translate): string[] {
  const { MAX_DIMENSION, MAX_FOOTPRINT, MAX_HEIGHT } = DESIGNER_CONSTRAINTS;
  const tooLarge = (field: string, max: number): string =>
    t('binDesigner.designJson.error.sizeTooLarge', { field, max });
  const isOver = (value: unknown, max: number): boolean =>
    typeof value === 'number' && Number.isFinite(value) && value > max;
  const isSide = (value: unknown): value is number =>
    typeof value === 'number' && value > 0 && value <= MAX_DIMENSION;

  const errors: string[] = [];
  if (isOver(p.width, MAX_DIMENSION)) errors.push(tooLarge('width', MAX_DIMENSION));
  if (isOver(p.depth, MAX_DIMENSION)) errors.push(tooLarge('depth', MAX_DIMENSION));
  if (isOver(p.height, MAX_HEIGHT)) errors.push(tooLarge('height', MAX_HEIGHT));
  if (isSide(p.width) && isSide(p.depth) && !fitsFootprint(p.width, p.depth)) {
    errors.push(tooLarge('width × depth', MAX_FOOTPRINT));
  }
  return errors;
}

/**
 * Validate bin parameters object structure.
 * Checks required fields and basic type constraints.
 * Does not perform exhaustive validation - migrateParams handles missing fields.
 *
 * @param params - Unknown value to validate as BinParams
 * @param t - Translation function for localized error messages
 * @returns Validation result with success flag and error messages
 *
 * @example
 * ```ts
 * const result = validateImportedBinParams(unknownData, t);
 * if (result.valid) {
 *   const params = migrateParams(unknownData as Partial<BinParams>);
 * }
 * ```
 */
export function validateImportedBinParams(params: unknown, t: Translate): ValidateBinParamsResult {
  const errors: string[] = [];

  if (!params || typeof params !== 'object') {
    return {
      valid: false,
      errors: [t('binDesigner.designJson.error.paramsNotObject')],
    };
  }

  const p = params as Record<string, unknown>;

  // Validate dimensions
  if (typeof p.width !== 'number' || !Number.isFinite(p.width) || p.width <= 0) {
    errors.push(t('binDesigner.designJson.error.widthInvalid'));
  }
  if (typeof p.depth !== 'number' || !Number.isFinite(p.depth) || p.depth <= 0) {
    errors.push(t('binDesigner.designJson.error.depthInvalid'));
  }
  if (typeof p.height !== 'number' || !Number.isFinite(p.height) || p.height <= 0) {
    errors.push(t('binDesigner.designJson.error.heightInvalid'));
  }
  errors.push(...sizesOverLimit(p, t));

  // Validate grid/height units
  if (typeof p.gridUnitMm !== 'number' || !Number.isFinite(p.gridUnitMm) || p.gridUnitMm <= 0) {
    errors.push(t('binDesigner.designJson.error.gridUnitMmInvalid'));
  }
  if (
    typeof p.heightUnitMm !== 'number' ||
    !Number.isFinite(p.heightUnitMm) ||
    p.heightUnitMm <= 0
  ) {
    errors.push(t('binDesigner.designJson.error.heightUnitMmInvalid'));
  }

  // Validate base config
  if (!p.base || typeof p.base !== 'object') {
    errors.push(t('binDesigner.designJson.error.baseNotObject'));
  } else {
    const base = p.base as Record<string, unknown>;
    if (typeof base.style !== 'string') {
      errors.push(t('binDesigner.designJson.error.baseStyleNotString'));
    }
  }

  // Validate style
  if (typeof p.style !== 'string' || !(BIN_STYLES as readonly string[]).includes(p.style)) {
    errors.push(t('binDesigner.designJson.error.styleInvalid', { styles: BIN_STYLES.join(', ') }));
  }

  // Validate compartments config
  if (!p.compartments || typeof p.compartments !== 'object') {
    errors.push(t('binDesigner.designJson.error.compartmentsNotObject'));
  } else {
    const comp = p.compartments as Record<string, unknown>;

    const { MIN_COMPARTMENT_GRID, MAX_COMPARTMENT_GRID } = DESIGNER_CONSTRAINTS;
    if (
      typeof comp.cols !== 'number' ||
      !Number.isInteger(comp.cols) ||
      comp.cols < MIN_COMPARTMENT_GRID ||
      comp.cols > MAX_COMPARTMENT_GRID
    ) {
      errors.push(
        t('binDesigner.designJson.error.compartmentsColsRange', {
          min: MIN_COMPARTMENT_GRID,
          max: MAX_COMPARTMENT_GRID,
        })
      );
    }
    if (
      typeof comp.rows !== 'number' ||
      !Number.isInteger(comp.rows) ||
      comp.rows < MIN_COMPARTMENT_GRID ||
      comp.rows > MAX_COMPARTMENT_GRID
    ) {
      errors.push(
        t('binDesigner.designJson.error.compartmentsRowsRange', {
          min: MIN_COMPARTMENT_GRID,
          max: MAX_COMPARTMENT_GRID,
        })
      );
    }
    if (!Array.isArray(comp.cells)) {
      errors.push(t('binDesigner.designJson.error.compartmentsCellsNotArray'));
    } else {
      const expectedLength =
        typeof comp.cols === 'number' && typeof comp.rows === 'number' ? comp.cols * comp.rows : 0;
      if (comp.cells.length !== expectedLength) {
        errors.push(
          t('binDesigner.designJson.error.compartmentsCellsLength', {
            expected: expectedLength,
            got: comp.cells.length,
          })
        );
      }
      if (!comp.cells.every(Number.isInteger)) {
        errors.push(t('binDesigner.designJson.error.compartmentsCellsNotIntegers'));
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
