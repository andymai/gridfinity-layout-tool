/**
 * Strict import validation for layouts.
 *
 * Rejects the entire layout if any bin is structurally invalid, references
 * a missing layer, or fails placement (bounds, height, collision, blocked
 * zones). Use `salvageImport` from `validationSalvage` when you'd rather
 * move problematic bins to staging instead of rejecting the whole document.
 *
 * The `PLACEMENT_REASON_MESSAGE` map is shared with `validationSalvage` so
 * both pathways speak with the same vocabulary.
 */

import type { Bin, Layout, ValidationReason } from '@/core/types';
import type { TFunction } from '@/i18n';
import {
  GRID_PITCH_MM_MAX,
  GRID_PITCH_MM_MIN,
  HEIGHT_UNIT_MM_MAX,
  HEIGHT_UNIT_MM_MIN,
  normalizeDrawerOutline,
} from './drawerOutline';
import { migrateLayoutFields } from './layoutMigration';
import { badOptionalFields } from './layoutOptionalFields';
import { dropOrphanedPairs } from './binPairs';
import {
  binId as toBinId,
  layerId as toLayerId,
  categoryId as toCategoryId,
  designId as toDesignId,
  mm,
  gridUnits,
  heightUnits,
} from '@/core/types';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { isOk } from '@/core/result';
import {
  isValidDrawer,
  isValidLayer,
  isValidBin,
  isValidCategory,
  type BinShape,
  type DrawerShape,
} from './validationGuards';
import { canPlaceFootprint } from './validationPlacement';
import { wellFormedCellMask } from './binShape';
import { validateCustomProperties } from './validationProperties';

/** Human-readable suffixes for placement failure reasons. */
export const PLACEMENT_REASON_MESSAGE: Record<ValidationReason, string> = {
  out_of_bounds: 'is out of bounds',
  exceeds_width: 'exceeds drawer width',
  exceeds_depth: 'exceeds drawer depth',
  exceeds_height: 'would stack past the drawer top',
  invalid_layer: 'references invalid layer',
  blocked_zone: 'would rest on clearance reserved above another bin',
  collision: 'collides with another bin',
  outside_drawer: 'is outside the drawer shape',
};

export type ValidationSuccess = { valid: true; errors: readonly []; layout: Layout };
export type ValidationFailure = { valid: false; errors: string[] };
export type ImportValidationResult = ValidationSuccess | ValidationFailure;

const UNIT_RANGES = [
  ['gridUnitMm', GRID_PITCH_MM_MIN, GRID_PITCH_MM_MAX],
  ['gridUnitMmY', GRID_PITCH_MM_MIN, GRID_PITCH_MM_MAX],
  ['heightUnitMm', HEIGHT_UNIT_MM_MIN, HEIGHT_UNIT_MM_MAX],
] as const;

export function validateImport(data: unknown, t?: TFunction): ImportValidationResult {
  const errors: string[] = [];

  if (!data || typeof data !== 'object') {
    return { valid: false, errors: ['Invalid data format'] };
  }

  const layout = data as Record<string, unknown>;

  // Required fields — version/name must be non-empty strings, not just truthy,
  // so downstream display code can safely call string methods.
  if (layout.version === undefined || layout.version === null) {
    errors.push('Missing version');
  } else if (typeof layout.version !== 'string' || layout.version.trim().length === 0) {
    errors.push('Invalid version: must be a non-empty string');
  }
  if (layout.name === undefined || layout.name === null) {
    errors.push('Missing name');
  } else if (typeof layout.name !== 'string' || layout.name.trim().length === 0) {
    errors.push('Invalid name: must be a non-empty string');
  }
  if (!Array.isArray(layout.layers)) errors.push('Invalid layers');
  if (!Array.isArray(layout.bins)) errors.push('Invalid bins');
  if (!Array.isArray(layout.categories)) errors.push('Invalid categories');

  // Validate drawer using type guard
  if (!isValidDrawer(layout.drawer)) {
    errors.push('Invalid drawer: must have width, depth, and height as numbers');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // After validation, we can safely access these
  const drawer = layout.drawer as DrawerShape;
  const layers = layout.layers as unknown[];
  const bins = layout.bins as unknown[];
  const categories = layout.categories as unknown[];

  // Drawer constraints
  if (drawer.width < CONSTRAINTS.GRID_MIN || drawer.width > CONSTRAINTS.GRID_MAX) {
    errors.push(`Drawer width must be ${CONSTRAINTS.GRID_MIN}-${CONSTRAINTS.GRID_MAX}`);
  }
  if (drawer.depth < CONSTRAINTS.GRID_MIN || drawer.depth > CONSTRAINTS.GRID_MAX) {
    errors.push(`Drawer depth must be ${CONSTRAINTS.GRID_MIN}-${CONSTRAINTS.GRID_MAX}`);
  }

  // The units size everything that the layout's bins are built from, and the
  // server builds files from layouts that anyone sends.
  for (const [key, min, max] of UNIT_RANGES) {
    const value = layout[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !(value >= min && value <= max)) {
      errors.push(`${key} must be ${min}-${max}`);
    }
  }
  errors.push(...badOptionalFields(layout).map((path) => `${path} is not valid`));

  // Layer constraints
  if (layers.length < CONSTRAINTS.LAYERS_MIN || layers.length > CONSTRAINTS.LAYERS_MAX) {
    errors.push(`Must have ${CONSTRAINTS.LAYERS_MIN}-${CONSTRAINTS.LAYERS_MAX} layers`);
  }

  // Validate each layer using type guard and collect IDs
  const layerIds = new Set<string>();
  const validLayers = layers.filter(isValidLayer);
  layers.forEach((layer, i) => {
    if (!isValidLayer(layer)) {
      errors.push(`Layer ${i} is invalid: must have id, name, and height`);
    } else {
      layerIds.add(layer.id);
    }
  });
  layerIds.add(STAGING_ID);

  // Validate each bin using type guard
  // First pass: validate structure and collect valid bins
  const validatedBins: Bin[] = [];
  bins.forEach((bin, i) => {
    if (!isValidBin(bin)) {
      errors.push(`Bin ${i} is invalid: must have id, layerId, x, y, width, depth, height`);
      return;
    }
    if (!layerIds.has(bin.layerId)) {
      errors.push(`Bin ${i} references invalid layer: ${bin.layerId}`);
      return;
    }
    if (isOversized(bin)) {
      errors.push(`Bin ${i} is larger than ${CONSTRAINTS.GRID_MAX} grid units`);
      return;
    }
    if (bin.height > CONSTRAINTS.MAX_STORED_BIN_HEIGHT) {
      const max = CONSTRAINTS.MAX_STORED_BIN_HEIGHT;
      errors.push(
        t
          ? t('layouts.import.error.binTooTall', { index: i, max })
          : `Bin ${i} is taller than ${max} height units`
      );
      return;
    }

    // For non-staging bins, check the footprint (bounds, drawer shape,
    // same-layer collisions). Stacks past the drawer top load and show as
    // such in the editor.
    if (bin.layerId !== STAGING_ID) {
      // Build partial layout with already-validated bins for collision checking
      const partialLayout: Layout = {
        version: '1.0',
        name: 'import-validation',
        drawer: {
          width: gridUnits(drawer.width),
          depth: gridUnits(drawer.depth),
          height: heightUnits(drawer.height),
        },
        layers: validLayers.map((l) => ({
          ...l,
          height: heightUnits((l as { height: number }).height),
        })) as Layout['layers'],
        bins: validatedBins,
        categories: [] as Layout['categories'],
        printBedSize: mm(CONSTRAINTS.PRINT_BED_MM_DEFAULT),
        gridUnitMm: mm(42),
        heightUnitMm: mm(7),
      };

      const placementResult = canPlaceFootprint(
        {
          x: gridUnits(bin.x),
          y: gridUnits(bin.y),
          width: gridUnits(bin.width),
          depth: gridUnits(bin.depth),
          cellMask: wellFormedCellMask(bin.cellMask),
          halfTurned: bin.halfTurned === true,
        },
        toLayerId(bin.layerId),
        partialLayout
      );

      if (!placementResult.valid) {
        const message = PLACEMENT_REASON_MESSAGE[placementResult.reason] || 'has invalid placement';
        errors.push(`Bin ${i} ${message}`);
        return; // Don't add invalid bins to collision pool for subsequent checks
      }
      if (bin.height > drawer.height) {
        errors.push(`Bin ${i} is taller than the drawer`);
        return;
      }
    }

    // Add to validated bins for subsequent collision checks
    validatedBins.push({
      id: toBinId(bin.id),
      layerId: toLayerId(bin.layerId),
      x: gridUnits(bin.x),
      y: gridUnits(bin.y),
      width: gridUnits(bin.width),
      depth: gridUnits(bin.depth),
      height: heightUnits(bin.height),
      category: toCategoryId(bin.category || ''),
      label: bin.label || '',
      notes: bin.notes || '',
      customProperties: bin.customProperties,
      linkedDesignId: bin.linkedDesignId ? toDesignId(bin.linkedDesignId) : undefined,
      pairId: bin.pairId,
      pairRole: bin.pairRole,
      cellMask: wellFormedCellMask(bin.cellMask),
      halfTurned: bin.halfTurned === true,
    });

    // Validate custom properties if present
    if (bin.customProperties) {
      const propsResult = validateCustomProperties(bin.customProperties);
      if (!isOk(propsResult)) {
        const errObj = propsResult.error;
        const detail =
          errObj.code === 'VALIDATION_IMPORT_FAILED'
            ? errObj.errors[0] || errObj.message
            : errObj.message;
        errors.push(`Bin ${i}: ${detail}`);
      }
    }
  });

  // Validate each category using type guard and check uniqueness
  const categoryNames = new Set<string>();
  categories.forEach((cat, i) => {
    if (!isValidCategory(cat)) {
      errors.push(`Category ${i} is invalid: must have id, name, and color`);
      return;
    }
    const name = cat.name.toLowerCase();
    if (categoryNames.has(name)) {
      errors.push(`Duplicate category name: ${cat.name}`);
    }
    categoryNames.add(name);
  });

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Never trust a stored outline: crop it to the current drawer extent (an
  // old client may have resized the drawer without adapting the shape) and
  // drop it when invalid or rectangle-equivalent. Half-pairs are unpaired for
  // the same reason: a dangling pairId makes every pair expansion a no-op.
  const typedLayout = migrateLayoutFields(layout) as Layout;
  return {
    valid: true,
    errors: [],
    layout: normalizeDrawerOutline({
      ...typedLayout,
      bins: [...dropOrphanedPairs<Bin>(typedLayout.bins.map(withTextFields).map(withCheckedShape))],
    }),
  };
}

function isOversized(bin: BinShape): boolean {
  return bin.width > CONSTRAINTS.GRID_MAX || bin.depth > CONSTRAINTS.GRID_MAX;
}

/** A malformed shape reads as the bin's rectangle, as placement checked it. */
function withCheckedShape(bin: Bin): Bin {
  if (!('cellMask' in bin)) return bin;
  const { cellMask: raw, ...rest } = bin;
  const cellMask = wellFormedCellMask(raw);
  return cellMask ? { ...rest, cellMask } : rest;
}

/**
 * Stored shares and hand-written files may omit both fields, and every reader
 * of a bin calls string methods on them.
 */
function withTextFields(bin: Bin): Bin {
  const { label, notes } = bin as BinShape;
  return label === undefined || notes === undefined
    ? { ...bin, label: label ?? '', notes: notes ?? '' }
    : bin;
}
