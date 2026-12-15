/**
 * Lenient ("salvage") import validation for layouts loaded from local
 * storage.
 *
 * Where `validateImport` rejects the entire layout if any single bin is
 * invalid, `salvageImport` keeps the layout but moves problematic bins
 * into staging so the user can continue editing. Structural problems
 * (missing drawer, layer count out of bounds, invalid categories) still
 * fail outright — those can't be safely papered over.
 *
 * Returns the salvaged layout plus a list of human-readable messages
 * about which bins were moved and why.
 */

import { WALL_TAPER_PROFILES } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { normalizeDrawerOutline } from './drawerOutline';
import { dropOrphanedPairs } from './binPairs';
import { migrateLayoutFields } from './layoutMigration';
import { sanitizeBinItems } from './binItems';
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
import { isValidDrawer, isValidLayer, isValidBin, isValidCategory } from './validationGuards';
import { canPlaceFootprint } from './validationPlacement';
import { wellFormedCellMask } from './binShape';
import { validateImport, PLACEMENT_REASON_MESSAGE } from './validationImport';
import { migrateSlant } from './slantPlan';

export type SalvageSuccess = { valid: true; layout: Layout; salvaged: string[] };
export type SalvageFailure = { valid: false; salvaged?: undefined; layout?: undefined };
export type SalvageResult = SalvageSuccess | SalvageFailure;

const CHECKED_FIELDS = [
  'clearanceHeight',
  'extendToMargin',
  'marginTaper',
  'overhang',
  'locked',
  'items',
  'slant',
  'halfTurned',
  'cellMask',
] as const satisfies readonly (keyof Bin)[];

type CheckedFields = Pick<Bin, (typeof CHECKED_FIELDS)[number]>;

const isNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isOptionalBoolean = (value: unknown): boolean =>
  value === undefined || typeof value === 'boolean';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isMarginTaper(value: unknown): value is NonNullable<Bin['marginTaper']> {
  return (
    isRecord(value) &&
    WALL_TAPER_PROFILES.some((profile) => profile === value.profile) &&
    isNonNegative(value.bandHeight) &&
    isOptionalBoolean(value.enabled) &&
    (value.flare === undefined || isNonNegative(value.flare)) &&
    (value.angleDeg === undefined || isNonNegative(value.angleDeg))
  );
}

function hasSides(value: Record<string, unknown>): boolean {
  return [value.left, value.right, value.front, value.back].every(isNonNegative);
}

function isWallTaper(value: unknown): boolean {
  return (
    isRecord(value) &&
    WALL_TAPER_PROFILES.some((profile) => profile === value.profile) &&
    isNonNegative(value.bandHeight) &&
    hasSides(value) &&
    isOptionalBoolean(value.enabled) &&
    (value.angleDeg === undefined || (isRecord(value.angleDeg) && hasSides(value.angleDeg)))
  );
}

/** A malformed taper goes alone; the overhang under it still holds. */
function wellFormedOverhang(value: unknown): Bin['overhang'] {
  if (
    !isRecord(value) ||
    !hasSides(value) ||
    !isOptionalBoolean(value.enabled) ||
    !isOptionalBoolean(value.feet)
  ) {
    return undefined;
  }
  const { taper, ...overhang } = value;
  return (isWallTaper(taper) ? { ...overhang, taper } : overhang) as unknown as NonNullable<
    Bin['overhang']
  >;
}

const CHECKED_FIELD_SET: ReadonlySet<string> = new Set(CHECKED_FIELDS);

function withoutCheckedFields(bin: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(bin).filter(([key]) => !CHECKED_FIELD_SET.has(key)));
}

/** The structural guard never looks at these, so a damaged bin's malformed one is dropped alone. */
function wellFormedCheckedFields(bin: object): Partial<CheckedFields> {
  const raw: Record<string, unknown> = { ...bin };
  const overhang = wellFormedOverhang(raw.overhang);
  const items = sanitizeBinItems(raw.items);
  const slant = migrateSlant(raw.slant);
  const cellMask = wellFormedCellMask(raw.cellMask);
  return {
    ...(isNonNegative(raw.clearanceHeight)
      ? { clearanceHeight: heightUnits(raw.clearanceHeight) }
      : {}),
    ...(typeof raw.extendToMargin === 'boolean' ? { extendToMargin: raw.extendToMargin } : {}),
    ...(isMarginTaper(raw.marginTaper) ? { marginTaper: raw.marginTaper } : {}),
    ...(overhang ? { overhang } : {}),
    ...(raw.locked === true ? { locked: true } : {}),
    ...(items ? { items } : {}),
    ...(slant ? { slant } : {}),
    ...(raw.halfTurned === true ? { halfTurned: true } : {}),
    ...(cellMask ? { cellMask } : {}),
  };
}

/** A stashed bin has left the position its explicit overhang was computed for. */
function toStaging({ overhang: _overhang, ...bin }: Bin): Bin {
  return { ...bin, layerId: STAGING_ID };
}

export function salvageImport(data: unknown): SalvageResult {
  // Run strict validation first — if it passes, no salvaging needed
  const strict = validateImport(data);
  if (strict.valid) {
    return { valid: true, layout: strict.layout, salvaged: [] };
  }

  // Check if the structural shape is valid (drawer, layers, etc.)
  // We re-validate the core structure but handle bin errors leniently
  if (!data || typeof data !== 'object') {
    return { valid: false };
  }

  const raw = data as Record<string, unknown>;

  // Structural checks — these are fatal (can't salvage without them).
  // version/name must be non-empty strings; otherwise display formatting
  // (.slice, .trim) on the salvaged layout would later crash.
  if (
    typeof raw.version !== 'string' ||
    raw.version.trim().length === 0 ||
    typeof raw.name !== 'string' ||
    raw.name.trim().length === 0
  ) {
    return { valid: false };
  }
  if (!isValidDrawer(raw.drawer)) return { valid: false };
  if (!Array.isArray(raw.layers) || !Array.isArray(raw.bins) || !Array.isArray(raw.categories)) {
    return { valid: false };
  }

  const drawer = raw.drawer;
  if (drawer.width < CONSTRAINTS.GRID_MIN || drawer.width > CONSTRAINTS.GRID_MAX) {
    return { valid: false };
  }
  if (drawer.depth < CONSTRAINTS.GRID_MIN || drawer.depth > CONSTRAINTS.GRID_MAX) {
    return { valid: false };
  }

  const layers = raw.layers as unknown[];
  if (layers.length < CONSTRAINTS.LAYERS_MIN || layers.length > CONSTRAINTS.LAYERS_MAX) {
    return { valid: false };
  }

  const validLayers = layers.filter(isValidLayer);
  if (validLayers.length !== layers.length) return { valid: false };

  const layerIds = new Set(validLayers.map((l) => l.id));
  layerIds.add(STAGING_ID);

  // Validate categories (fatal if structurally invalid)
  const categories = raw.categories as unknown[];
  for (const cat of categories) {
    if (!isValidCategory(cat)) return { valid: false };
  }

  // Now handle bins leniently — invalid bins get moved to staging
  const bins = raw.bins as unknown[];
  const salvaged: string[] = [];
  const resultBins: Bin[] = [];
  const validatedGridBins: Bin[] = []; // Pool for collision checking

  bins.forEach((bin, i) => {
    if (!isValidBin(bin)) {
      // Structurally invalid bins can't be salvaged (missing required fields)
      salvaged.push(`Bin ${i} is structurally invalid and was removed`);
      return;
    }

    // Spread first, as the strict path keeps each bin whole: a fixed field list
    // here strips every field it does not name from all the healthy bins.
    const typedBin: Bin = {
      ...withoutCheckedFields(bin),
      ...wellFormedCheckedFields(bin),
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
    };

    // Staging bins pass through
    if (bin.layerId === STAGING_ID) {
      resultBins.push(typedBin);
      return;
    }

    // Check if layer exists
    if (!layerIds.has(bin.layerId)) {
      salvaged.push(`Bin ${i} references invalid layer and was moved to staging`);
      resultBins.push(toStaging(typedBin));
      return;
    }

    // Check the footprint (bounds, drawer shape, same-layer collisions)
    const partialLayout: Layout = {
      version: '1.0',
      name: 'salvage-validation',
      drawer: {
        width: gridUnits(drawer.width),
        depth: gridUnits(drawer.depth),
        height: heightUnits(drawer.height),
      },
      layers: validLayers.map((l) => ({
        ...l,
        height: heightUnits((l as { height: number }).height),
      })) as Layout['layers'],
      bins: validatedGridBins,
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
        cellMask: typedBin.cellMask,
        halfTurned: typedBin.halfTurned,
      },
      toLayerId(bin.layerId),
      partialLayout
    );

    if (!placementResult.valid || bin.height > drawer.height) {
      const message = !placementResult.valid
        ? PLACEMENT_REASON_MESSAGE[placementResult.reason] || 'has invalid placement'
        : 'is taller than the drawer';
      salvaged.push(`Bin ${i} ${message} and was moved to staging`);
      resultBins.push(toStaging(typedBin));
      return;
    }

    // Valid bin — add to grid and collision pool
    validatedGridBins.push(typedBin);
    resultBins.push(typedBin);
  });

  // Build salvaged layout. A salvage that dropped one half of a pair must
  // unpair the survivor, or its pair expansion dangles forever.
  const salvageLayout: Layout = {
    ...(migrateLayoutFields(raw) as Layout),
    bins: [...dropOrphanedPairs(resultBins)],
  };

  return { valid: true, layout: normalizeDrawerOutline(salvageLayout), salvaged };
}
