/**
 * Server-side validation for cloud sharing.
 * Adapted from client-side validation but with stricter limits.
 */

import { sanitizeString } from './sanitize.js';
export { sanitizeString } from './sanitize.js';
import { isNumber, isObject, inRange } from './validationUtils.js';
import { isValidDrawer, sanitizeDrawer } from './drawerValidation.js';
import { isValidBaseplateId, validateBaseplateShare } from './baseplateValidation.js';
import type { DrawerShape } from './drawerValidation.js';
import { DESIGN_ID_MAX_LENGTH, RESERVED_PROPERTY_KEYS } from './sharedDesignsValidation.js';
import { SHARE_CONSTRAINTS } from './shareConstraints.js';
import { sanitizeBinFitFields } from './binFitValidation.js';
import { sanitizeBinItems } from './binItemsValidation.js';
import type { BinItemShape } from './binItemsValidation.js';
import type { BinFitFields } from './binFitValidation.js';
import type { ValidationError } from './shareConstraints.js';
import { sanitizeSlant } from './slantValidation.js';
import type { SlantShape } from './slantValidation.js';
export { SHARE_CONSTRAINTS } from './shareConstraints.js';
export type { ValidationError } from './shareConstraints.js';
export {
  validateSharedDesigns,
  isSharedDesignsError,
  sharedDesignMeshHashes,
} from './sharedDesignsValidation.js';
export type { SharedDesignShape, SharedDesignsResult } from './sharedDesignsValidation.js';

interface LayerShape {
  id: string;
  name: string;
  height: number;
}

interface BinShape extends BinFitFields {
  id: string;
  layerId: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  category?: string;
  // Required (empty when absent) to match the local `Bin` invariant; the 3D
  // view crashes on `bin.notes.trim()` if these arrive as undefined.
  label: string;
  notes: string;
  customProperties?: Record<string, string>;
  items?: BinItemShape[];
  linkedDesignId?: string;
  locked?: boolean;
  printed?: boolean;
  pairId?: string;
  pairRole?: 'block' | 'rest';
  slant?: SlantShape;
}

/** Dropped alone when malformed, like the drawer-fit fields. */
function binSlant(bin: unknown): { slant?: SlantShape } {
  const slant =
    typeof bin === 'object' && bin !== null
      ? sanitizeSlant((bin as { slant?: unknown }).slant)
      : null;
  return slant ? { slant } : {};
}

interface CategoryShape {
  id: string;
  name: string;
  color: string;
}

interface LayoutShape {
  version: string;
  name: string;
  drawer: DrawerShape;
  layers: LayerShape[];
  bins: BinShape[];
  categories: CategoryShape[];
  printBedSize?: number;
  printBedDepth?: number;
  gridUnitMm?: number;
  gridUnitMmY?: number;
  heightUnitMm?: number;
  magnetAnchor?: 'edge' | 'center';
  lowProfileBase?: true;
  baseplateParams?: Record<string, unknown>;
  /** The owner's library design; carried for cloud sync only, shares strip it. */
  activeBaseplateId?: string;
  /** Library folder, carried for cloud sync only; shares strip it. */
  folderId?: string;
}

const FOLDER_ID_PATTERN = /^folder_\d+_[a-z0-9]{1,8}$/;

export function isValidFolderId(value: unknown): value is string {
  return typeof value === 'string' && FOLDER_ID_PATTERN.test(value);
}

/**
 * A share is public; the owner's library placement and the design link into
 * their own baseplate library stay home.
 */
export function withoutLibraryPlacement<
  T extends { folderId?: string; activeBaseplateId?: string },
>(layout: T): Omit<T, 'folderId' | 'activeBaseplateId'> {
  const { folderId: _folderId, activeBaseplateId: _activeBaseplateId, ...rest } = layout;
  return rest;
}

/**
 * Plate settings that fail validation are dropped rather than failing the
 * layout: the drawer and bins still have to sync.
 */
function sanitizeBaseplateParams(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  const payload = { type: 'baseplate', version: 1, params: value };
  const result = validateBaseplateShare(
    payload,
    Buffer.byteLength(JSON.stringify(payload), 'utf8')
  );
  return result.valid ? result.payload.params : undefined;
}

/** `field` names the rejected part of the layout. It holds no request text, so it is safe to log. */
interface LayoutRejection {
  valid: false;
  error: ValidationError & { field: string };
}

export type ValidationResult = { valid: true; layout: LayoutShape } | LayoutRejection;

function rejectLayout(
  code: ValidationError['code'],
  field: string,
  message: string
): LayoutRejection {
  return { valid: false, error: { code, field, message } };
}

/**
 * Type guard for validation failure.
 * Helps TypeScript narrow the type in environments where control flow analysis is limited.
 */
export function isValidationError(result: ValidationResult): result is LayoutRejection {
  return !result.valid;
}

/**
 * Validate a layout for cloud sharing.
 * Returns sanitized layout on success.
 * Sync passes no limit for `maxBinSide`: the first app versions took a bin of
 * any size, and a refused layout would never reach the account again.
 */
export function validateShareLayout(
  data: unknown,
  jsonSize: number,
  maxBinSide: number = SHARE_CONSTRAINTS.GRID_MAX
): ValidationResult {
  // Size check first
  if (jsonSize > SHARE_CONSTRAINTS.MAX_SIZE_BYTES) {
    return rejectLayout(
      'SIZE_LIMIT',
      'layout',
      `Layout exceeds maximum size of ${SHARE_CONSTRAINTS.MAX_SIZE_BYTES / 1024}KB`
    );
  }

  if (!isObject(data)) {
    return rejectLayout('VALIDATION_ERROR', 'layout', 'Invalid layout format');
  }

  const layout = data;

  // Check required fields
  const requiredErrors: { problem: 'missing' | 'invalid'; field: string }[] = [];
  if (!layout.version || typeof layout.version !== 'string') {
    requiredErrors.push({ problem: 'missing', field: 'version' });
  }
  if (!layout.name || typeof layout.name !== 'string') {
    requiredErrors.push({ problem: 'missing', field: 'name' });
  }
  if (!isValidDrawer(layout.drawer)) {
    requiredErrors.push({ problem: 'invalid', field: 'drawer' });
  }
  if (!Array.isArray(layout.layers)) {
    requiredErrors.push({ problem: 'invalid', field: 'layers' });
  }
  if (!Array.isArray(layout.bins)) {
    requiredErrors.push({ problem: 'invalid', field: 'bins' });
  }
  if (!Array.isArray(layout.categories)) {
    requiredErrors.push({ problem: 'invalid', field: 'categories' });
  }

  if (requiredErrors.length > 0) {
    return rejectLayout(
      'VALIDATION_ERROR',
      requiredErrors.map(({ field }) => field).join(','),
      `Invalid layout: ${requiredErrors.map(({ problem, field }) => `${problem} ${field}`).join(', ')}`
    );
  }

  const drawer = layout.drawer as DrawerShape;
  const layers = layout.layers as unknown[];
  const bins = layout.bins as unknown[];
  const categories = layout.categories as unknown[];

  // Bin count check
  if (bins.length > SHARE_CONSTRAINTS.MAX_BINS) {
    return rejectLayout(
      'BIN_LIMIT',
      'bins',
      `Layout exceeds maximum of ${SHARE_CONSTRAINTS.MAX_BINS} bins`
    );
  }

  // Validate drawer dimensions
  if (
    !inRange(drawer.width, SHARE_CONSTRAINTS.GRID_MIN, SHARE_CONSTRAINTS.GRID_MAX) ||
    !inRange(drawer.depth, SHARE_CONSTRAINTS.GRID_MIN, SHARE_CONSTRAINTS.GRID_MAX)
  ) {
    return rejectLayout(
      'VALIDATION_ERROR',
      'drawer',
      `Drawer dimensions must be ${SHARE_CONSTRAINTS.GRID_MIN}-${SHARE_CONSTRAINTS.GRID_MAX}`
    );
  }

  // Validate layer count
  if (!inRange(layers.length, SHARE_CONSTRAINTS.LAYERS_MIN, SHARE_CONSTRAINTS.LAYERS_MAX)) {
    return rejectLayout(
      'VALIDATION_ERROR',
      'layers',
      `Must have ${SHARE_CONSTRAINTS.LAYERS_MIN}-${SHARE_CONSTRAINTS.LAYERS_MAX} layers`
    );
  }

  // Validate category count
  if (categories.length > SHARE_CONSTRAINTS.CATEGORIES_MAX) {
    return rejectLayout(
      'VALIDATION_ERROR',
      'categories',
      `Maximum ${SHARE_CONSTRAINTS.CATEGORIES_MAX} categories allowed`
    );
  }

  // Validate each layer
  const validatedLayers: LayerShape[] = [];
  for (const layer of layers) {
    if (!isValidLayer(layer)) {
      return rejectLayout('VALIDATION_ERROR', 'layers', 'Invalid layer structure');
    }
    validatedLayers.push({
      id: sanitizeString(layer.id, 64),
      name: sanitizeString(layer.name, SHARE_CONSTRAINTS.LABEL_MAX_LENGTH),
      height: layer.height,
    });
  }

  // Validate each bin
  const validatedBins: BinShape[] = [];
  for (const bin of bins) {
    if (!isValidBin(bin, maxBinSide)) {
      return rejectLayout('VALIDATION_ERROR', 'bins', 'Invalid bin structure');
    }

    // Validate and sanitize custom properties if present
    let validatedCustomProperties: Record<string, string> | undefined;
    if (
      bin.customProperties &&
      typeof bin.customProperties === 'object' &&
      !Array.isArray(bin.customProperties)
    ) {
      const props = bin.customProperties as Record<string, unknown>;
      const keys = Object.keys(props);

      // Check property count
      if (keys.length > SHARE_CONSTRAINTS.CUSTOM_PROPERTY_MAX_COUNT) {
        return rejectLayout(
          'VALIDATION_ERROR',
          'bins.customProperties',
          `Bin has too many custom properties (max ${SHARE_CONSTRAINTS.CUSTOM_PROPERTY_MAX_COUNT})`
        );
      }

      // Validate and sanitize each property
      const sanitized: Record<string, string> = {};
      let totalSize = 0;

      for (const key of keys) {
        const value = props[key];

        // Skip non-string values
        if (typeof value !== 'string') continue;

        const cleanKey = sanitizeString(key, SHARE_CONSTRAINTS.CUSTOM_PROPERTY_KEY_MAX_LENGTH);
        const cleanValue = sanitizeString(
          value,
          SHARE_CONSTRAINTS.CUSTOM_PROPERTY_VALUE_MAX_LENGTH
        );

        // Skip empty keys
        if (!cleanKey) continue;

        // Skip reserved keys
        if (RESERVED_PROPERTY_KEYS.includes(cleanKey)) continue;

        totalSize += cleanKey.length + cleanValue.length;

        // Check total size limit
        if (totalSize > SHARE_CONSTRAINTS.CUSTOM_PROPERTY_MAX_TOTAL_SIZE) {
          return rejectLayout(
            'VALIDATION_ERROR',
            'bins.customProperties',
            `Bin custom properties exceed size limit (max ${SHARE_CONSTRAINTS.CUSTOM_PROPERTY_MAX_TOTAL_SIZE / 1024}KB)`
          );
        }

        sanitized[cleanKey] = cleanValue;
      }

      if (Object.keys(sanitized).length > 0) {
        validatedCustomProperties = sanitized;
      }
    }

    validatedBins.push({
      id: sanitizeString(bin.id, 64),
      layerId: sanitizeString(bin.layerId, 64),
      x: bin.x,
      y: bin.y,
      width: bin.width,
      depth: bin.depth,
      height: bin.height,
      category: bin.category ? sanitizeString(bin.category, 64) : undefined,
      label: bin.label ? sanitizeString(bin.label, SHARE_CONSTRAINTS.LABEL_MAX_LENGTH) : '',
      notes: bin.notes ? sanitizeString(bin.notes, SHARE_CONSTRAINTS.NOTES_MAX_LENGTH) : '',
      customProperties: validatedCustomProperties,
      items: sanitizeBinItems(bin.items),
      // Dropping this stripped the recipient's only handle on the bin's design
      //; the payload it points at travels alongside as `linkedDesigns`.
      linkedDesignId: bin.linkedDesignId
        ? sanitizeString(bin.linkedDesignId, DESIGN_ID_MAX_LENGTH)
        : undefined,
      // The size lock is authoring intent, so a shared drawer arrives with the
      // same bins frozen the sender froze.
      locked: bin.locked === true ? true : undefined,
      printed: bin.printed === true ? true : undefined,
      // Pairing travels too, or a shared knife block arrives divorced from its
      // rest and every pair-expanding operation stops working on it.
      pairId: typeof bin.pairId === 'string' ? sanitizeString(bin.pairId, 64) : undefined,
      pairRole: bin.pairRole === 'block' || bin.pairRole === 'rest' ? bin.pairRole : undefined,
      ...sanitizeBinFitFields(bin),
      ...binSlant(bin),
    });
  }

  // Validate each category
  const validatedCategories: CategoryShape[] = [];
  for (const cat of categories) {
    if (!isValidCategory(cat)) {
      return rejectLayout('VALIDATION_ERROR', 'categories', 'Invalid category structure');
    }
    validatedCategories.push({
      id: sanitizeString(cat.id, 64),
      name: sanitizeString(cat.name, SHARE_CONSTRAINTS.LABEL_MAX_LENGTH),
      color: sanitizeColor(cat.color),
    });
  }

  const baseplateParams = sanitizeBaseplateParams(layout.baseplateParams);

  // Return sanitized layout
  return {
    valid: true,
    layout: {
      version: sanitizeString(String(layout.version), 10),
      name: sanitizeString(String(layout.name), SHARE_CONSTRAINTS.NAME_MAX_LENGTH),
      drawer: sanitizeDrawer(drawer),
      layers: validatedLayers,
      bins: validatedBins,
      categories: validatedCategories,
      printBedSize: isNumber(layout.printBedSize) ? layout.printBedSize : undefined,
      printBedDepth: isNumber(layout.printBedDepth) ? layout.printBedDepth : undefined,
      gridUnitMm: isNumber(layout.gridUnitMm) ? layout.gridUnitMm : undefined,
      // Match the command/store invariant (1–200mm). A shared layout with a
      // zero/negative/extreme Y pitch would break canvas scaling and physical
      // dimensions, so out-of-range values fall back to a square grid.
      gridUnitMmY:
        isNumber(layout.gridUnitMmY) && layout.gridUnitMmY >= 1 && layout.gridUnitMmY <= 200
          ? layout.gridUnitMmY
          : undefined,
      heightUnitMm: isNumber(layout.heightUnitMm) ? layout.heightUnitMm : undefined,
      magnetAnchor:
        layout.magnetAnchor === 'edge' || layout.magnetAnchor === 'center'
          ? layout.magnetAnchor
          : undefined,
      ...(layout.lowProfileBase === true ? { lowProfileBase: true as const } : {}),
      ...(baseplateParams ? { baseplateParams } : {}),
      // The client only resolves a link alongside inline params; a link left
      // without them would show a design while drawing default padding.
      ...(baseplateParams && isValidBaseplateId(layout.activeBaseplateId)
        ? { activeBaseplateId: layout.activeBaseplateId }
        : {}),
      ...(isValidFolderId(layout.folderId) ? { folderId: layout.folderId } : {}),
    },
  };
}

function isValidLayer(value: unknown): value is LayerShape {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    isNumber(value.height) &&
    inRange(value.height, SHARE_CONSTRAINTS.HEIGHT_MIN, SHARE_CONSTRAINTS.GRID_MAX)
  );
}

function isValidBin(value: unknown, maxSide: number): value is BinShape {
  if (!isObject(value)) return false;
  // `category`/`label`/`notes` must be string-or-absent before they reach
  // `sanitizeString`, which calls `.replace` and throws on non-strings.
  const optString = (v: unknown): boolean => v === undefined || typeof v === 'string';
  return (
    typeof value.id === 'string' &&
    typeof value.layerId === 'string' &&
    isNumber(value.x) &&
    isNumber(value.y) &&
    isNumber(value.width) &&
    isNumber(value.depth) &&
    isNumber(value.height) &&
    value.width > 0 &&
    value.depth > 0 &&
    value.width <= maxSide &&
    value.depth <= maxSide &&
    inRange(value.height, SHARE_CONSTRAINTS.BIN_HEIGHT_MIN, SHARE_CONSTRAINTS.BIN_HEIGHT_MAX) &&
    optString(value.category) &&
    optString(value.label) &&
    optString(value.notes) &&
    optString(value.linkedDesignId)
  );
}

function isValidCategory(value: unknown): value is CategoryShape {
  if (!isObject(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.color === 'string'
  );
}

function sanitizeColor(color: string): string {
  // Ensure valid hex color format
  const match = color.match(/^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/);
  if (match) {
    let hex = match[1].toLowerCase();
    // Expand 3-char to 6-char (#abc -> #aabbcc)
    if (hex.length === 3) {
      hex = hex
        .split('')
        .map((c) => c + c)
        .join('');
    }
    return '#' + hex;
  }
  return '#888888'; // Default gray for invalid colors
}

// Export constraints for use in other modules
