/** Cutout validation for shared bin designs: cutout config, shapes and their labels, group names, mesh assets. */

import { isNumber, inRange, isString, isObject } from './validationUtils.js';
import {
  CONSTRAINTS,
  VALID_LABEL_PLATE_ICONS,
  VALID_LABEL_PLATE_WIDTHS,
} from './designerValidationConstants.js';
import { toolSetPartError } from './toolSetValidation.js';
import { HEX_COLOR_REGEX } from './designerColorValidation.js';
import { validateTextStyleOverride, LABEL_TEXT_MAX_LENGTH } from './designerTextValidation.js';
import { MAX_MESH_UPLOAD_BYTES, isMeshHash } from './meshFile.js';

const VALID_CUTOUT_COLOR_SCOPES = ['floor', 'floorAndWalls'] as const;
/** Mirrors the client `CUTOUT_OPEN_SIDES`. */
const VALID_CUTOUT_OPEN_SIDES = ['front', 'back', 'left', 'right'] as const;
/** Mirrors the client `MIN_OPEN_SIDE_WIDTH_MM`. */
const MIN_OPEN_SIDE_WIDTH_MM = 1;

export const VALID_CUTOUT_FILL_REFERENCES = ['rim', 'floor'] as const;

/** Cross-boundary contract: MUST match `RAISED_SHAPE_KINDS`. */
export const VALID_RAISED_SHAPE_KINDS = [
  'rectangle',
  'circle',
  'path',
  'polygon',
  'slot',
  'trapezoid',
] as const;

/** Cross-boundary contract: MUST match `CUTOUT_SPACING_EDGES`. */
export const VALID_CUTOUT_SPACING_EDGES = ['feature', 'hole'] as const;

function validateCutoutSpacing(value: unknown): string | null {
  if (!isObject(value)) return 'cutoutConfig.spacing must be an object';
  if (typeof value.keepApart !== 'boolean')
    return 'cutoutConfig.spacing.keepApart must be a boolean';
  const { MIN_CUTOUT_GAP_MM: min, MAX_CUTOUT_GAP_MM: max } = CONSTRAINTS;
  if (!isNumber(value.gapMm) || !inRange(value.gapMm, min, max)) {
    return `cutoutConfig.spacing.gapMm must be ${min}-${max}`;
  }
  if (!VALID_CUTOUT_SPACING_EDGES.includes(value.measureFrom as never)) {
    return `cutoutConfig.spacing.measureFrom must be one of: ${VALID_CUTOUT_SPACING_EDGES.join(', ')}`;
  }
  return null;
}

/**
 * Cross-boundary contract: MUST match `CUTOUT_LABEL_MODES` in
 * `src/features/bin-designer/types/cutout.ts`.
 */
export const VALID_CUTOUT_LABEL_MODES = ['engrave', 'socket'] as const;

/**
 * Cross-boundary contract: MUST match `STORED_CUTOUT_DEPTH_MODES` in
 * `src/features/bin-designer/types/cutout.ts`. `fixed` is stored as the
 * field's absence, so it is not a valid value.
 */
export const VALID_CUTOUT_DEPTH_MODES = ['floor', 'through'] as const;

/**
 * Cross-boundary contract: MUST match `CUTOUT_ENTRY_PROFILES` in
 * `src/features/bin-designer/types/cutout.ts`.
 */
export const VALID_CUTOUT_ENTRY_PROFILES = ['chamfer', 'round'] as const;

/**
 * Cross-boundary contract: MUST match `CUTOUT_FINGER_BOTTOMS` in
 * `src/features/bin-designer/types/cutout.ts`.
 */
export const VALID_CUTOUT_FINGER_BOTTOMS = ['curved', 'flat'] as const;

/**
 * Cross-boundary contract: MUST match `SPLIT_DEPTH_MODES` in
 * `src/features/bin-designer/types/cutout.ts`.
 */
export const VALID_SPLIT_DEPTH_MODES = ['floor'] as const;

function splitProblem(split: unknown): string | null {
  if (!isObject(split)) return 'must be an object';
  for (const end of ['a', 'b'] as const) {
    const p = split[end];
    if (
      !isObject(p) ||
      !isNumber(p.x) ||
      !isNumber(p.y) ||
      Math.abs(p.x) > CONSTRAINTS.MAX_SPLIT_POINT_MM ||
      Math.abs(p.y) > CONSTRAINTS.MAX_SPLIT_POINT_MM
    ) {
      return `.${end} must be a point within ±${CONSTRAINTS.MAX_SPLIT_POINT_MM} mm`;
    }
  }
  // Unbounded above, as the pocket's own depth is: a custom height unit can make
  // a bin taller than any fixed ceiling, and the generator clamps to the fill.
  if (!isNumber(split.cutDepth) || split.cutDepth <= 0) {
    return '.cutDepth must be above 0';
  }
  if (
    split.depthMode !== undefined &&
    !VALID_SPLIT_DEPTH_MODES.includes(split.depthMode as (typeof VALID_SPLIT_DEPTH_MODES)[number])
  ) {
    return `.depthMode must be one of: ${VALID_SPLIT_DEPTH_MODES.join(', ')}`;
  }
  if (
    split.floorMm !== undefined &&
    !(isNumber(split.floorMm) && inRange(split.floorMm, 0, CONSTRAINTS.MAX_CUTOUT_FLOOR_MM))
  ) {
    return `.floorMm must be between 0 and ${CONSTRAINTS.MAX_CUTOUT_FLOOR_MM}`;
  }
  return null;
}

/**
 * Global fill level for a cutout bin.
 *
 * `topOffset` reaches the generator as `wallHeight - topOffset`, so a
 * non-finite value propagates a NaN through every cutout's placement, and an
 * unbounded one is a cheap way to make a published design generate nothing.
 * `fillReference` only says which end the client re-anchors against, but it is
 * an enum on a public payload and cheaper to bound here than to reason about.
 */
export function validateCutoutConfig(value: unknown): string | null {
  if (!isObject(value)) return 'cutoutConfig must be an object';
  if (value.topOffset !== undefined) {
    if (
      !isNumber(value.topOffset) ||
      !inRange(value.topOffset, 0, CONSTRAINTS.MAX_WALL_HEIGHT_MM)
    ) {
      return `cutoutConfig.topOffset must be between 0 and ${CONSTRAINTS.MAX_WALL_HEIGHT_MM}`;
    }
  }
  if (
    value.fillReference !== undefined &&
    !VALID_CUTOUT_FILL_REFERENCES.includes(
      value.fillReference as (typeof VALID_CUTOUT_FILL_REFERENCES)[number]
    )
  ) {
    return `cutoutConfig.fillReference must be one of: ${VALID_CUTOUT_FILL_REFERENCES.join(', ')}`;
  }
  return value.spacing === undefined ? null : validateCutoutSpacing(value.spacing);
}

/**
 * Shapes raised from a hollow bin's floor. The same element as `cutouts`, so
 * the same checks, plus a length cap (each one is a boolean fuse, and a repeat
 * multiplies it) and the shape kinds that can stand as a solid.
 */
export function validateRaisedShapes(value: unknown): string | null {
  if (value === undefined) return null;
  if (!Array.isArray(value)) return 'raisedShapes must be an array';
  if (value.length > CONSTRAINTS.MAX_RAISED_SHAPES) {
    return `raisedShapes must have at most ${CONSTRAINTS.MAX_RAISED_SHAPES} entries`;
  }
  const err = validateCutouts(value);
  if (err) return err.replace(/^cutouts/, 'raisedShapes');
  for (let i = 0; i < value.length; i++) {
    const c: unknown = value[i];
    if (
      isObject(c) &&
      !VALID_RAISED_SHAPE_KINDS.includes(c.shape as (typeof VALID_RAISED_SHAPE_KINDS)[number])
    ) {
      return `raisedShapes[${i}].shape must be one of: ${VALID_RAISED_SHAPE_KINDS.join(', ')}`;
    }
  }
  return null;
}

/**
 * Cutouts are otherwise passed through untyped (their geometry is regenerated
 * client-side), but the shadow-board color fields flow into exported 3MF
 * material colors, so an untrusted `color` / `colorScope` must be rejected here.
 */
export function validateCutouts(value: unknown): string | null {
  if (!Array.isArray(value)) return 'cutouts must be an array';
  for (let i = 0; i < value.length; i++) {
    const c: unknown = value[i];
    if (!isObject(c)) return `cutouts[${i}] must be an object`;
    // Hex-only (no legacy slot IDs): this is a new field with no migration path,
    // and the color flows straight into 3MF material colors.
    if (c.color !== undefined && !(typeof c.color === 'string' && HEX_COLOR_REGEX.test(c.color))) {
      return `cutouts[${i}].color must be a hex color`;
    }
    if (
      c.colorScope !== undefined &&
      !VALID_CUTOUT_COLOR_SCOPES.includes(
        c.colorScope as (typeof VALID_CUTOUT_COLOR_SCOPES)[number]
      )
    ) {
      return `cutouts[${i}].colorScope must be one of: ${VALID_CUTOUT_COLOR_SCOPES.join(', ')}`;
    }
    if (
      c.libraryItemId !== undefined &&
      !(
        typeof c.libraryItemId === 'string' &&
        c.libraryItemId.length > 0 &&
        c.libraryItemId.length <= CONSTRAINTS.MAX_LIBRARY_ITEM_ID_LENGTH
      )
    ) {
      return `cutouts[${i}].libraryItemId must be a string of at most ${CONSTRAINTS.MAX_LIBRARY_ITEM_ID_LENGTH} chars`;
    }
    const partErr = toolSetPartError(c.toolSetPart);
    if (partErr) return `cutouts[${i}].${partErr}`;
    if (c.textStyle !== undefined) {
      const styleErr = validateTextStyleOverride(c.textStyle, `cutouts[${i}].textStyle`);
      if (styleErr) return styleErr;
    }
    if (c.keepApart !== undefined && typeof c.keepApart !== 'boolean') {
      return `cutouts[${i}].keepApart must be a boolean`;
    }
    // Lean feeds tan() in the generator's tool-extension math, so a NaN or an
    // absurd angle must stop here (same reasoning as cutoutConfig.topOffset).
    if (
      c.leanDeg !== undefined &&
      !(
        typeof c.leanDeg === 'number' &&
        Number.isFinite(c.leanDeg) &&
        Math.abs(c.leanDeg) <= CONSTRAINTS.MAX_CUTOUT_LEAN_DEG
      )
    ) {
      return `cutouts[${i}].leanDeg must be a number within ±${CONSTRAINTS.MAX_CUTOUT_LEAN_DEG}`;
    }
    // Taper sizes the narrow end of a trapezoid, so a NaN would reach the outline.
    if (
      c.taper !== undefined &&
      !(
        typeof c.taper === 'number' &&
        Number.isFinite(c.taper) &&
        Math.abs(c.taper) <= CONSTRAINTS.MAX_TRAPEZOID_TAPER
      )
    ) {
      return `cutouts[${i}].taper must be a number within ±${CONSTRAINTS.MAX_TRAPEZOID_TAPER}`;
    }
    if (
      c.entryProfile !== undefined &&
      !VALID_CUTOUT_ENTRY_PROFILES.includes(
        c.entryProfile as (typeof VALID_CUTOUT_ENTRY_PROFILES)[number]
      )
    ) {
      return `cutouts[${i}].entryProfile must be one of: ${VALID_CUTOUT_ENTRY_PROFILES.join(', ')}`;
    }
    if (
      c.finger !== undefined &&
      !(
        isObject(c.finger) &&
        VALID_CUTOUT_FINGER_BOTTOMS.includes(
          c.finger.bottom as (typeof VALID_CUTOUT_FINGER_BOTTOMS)[number]
        )
      )
    ) {
      return `cutouts[${i}].finger.bottom must be one of: ${VALID_CUTOUT_FINGER_BOTTOMS.join(', ')}`;
    }
    // The generator branches on the flag, so a string "true" must not ride into
    // storage reading as set on the server and unset in the editor.
    if (c.cradle !== undefined && typeof c.cradle !== 'boolean') {
      return `cutouts[${i}].cradle must be a boolean`;
    }
    if (c.split !== undefined) {
      const problem = splitProblem(c.split);
      if (problem) return `cutouts[${i}].split${problem.startsWith('.') ? problem : ` ${problem}`}`;
    }
    // The depth mode decides how deep the generator cuts, so an unknown one must
    // stop here rather than build silently as a fixed depth.
    if (
      c.depthMode !== undefined &&
      !VALID_CUTOUT_DEPTH_MODES.includes(c.depthMode as (typeof VALID_CUTOUT_DEPTH_MODES)[number])
    ) {
      return `cutouts[${i}].depthMode must be one of: ${VALID_CUTOUT_DEPTH_MODES.join(', ')}`;
    }
    if (
      c.floorMm !== undefined &&
      !(isNumber(c.floorMm) && inRange(c.floorMm, 0, CONSTRAINTS.MAX_CUTOUT_FLOOR_MM))
    ) {
      return `cutouts[${i}].floorMm must be between 0 and ${CONSTRAINTS.MAX_CUTOUT_FLOOR_MM}`;
    }
    // Open sides name walls the worker breaches, so an unknown entry must stop
    // here rather than ride into storage as an inert string. Each entry is a
    // spec object; a bare wall name is the form the first release wrote and
    // the client migrates it up.
    if (c.openSides !== undefined) {
      if (!Array.isArray(c.openSides) || c.openSides.length > VALID_CUTOUT_OPEN_SIDES.length) {
        return `cutouts[${i}].openSides must be an array of at most ${VALID_CUTOUT_OPEN_SIDES.length} sides`;
      }
      for (let k = 0; k < c.openSides.length; k++) {
        const entry = (c.openSides as unknown[])[k];
        const side = isObject(entry) ? entry.side : entry;
        if (!VALID_CUTOUT_OPEN_SIDES.includes(side as (typeof VALID_CUTOUT_OPEN_SIDES)[number])) {
          return `cutouts[${i}].openSides[${k}].side must be one of: ${VALID_CUTOUT_OPEN_SIDES.join(', ')}`;
        }
        if (isObject(entry)) {
          if (
            entry.widthMm !== undefined &&
            !(isNumber(entry.widthMm) && entry.widthMm >= MIN_OPEN_SIDE_WIDTH_MM)
          ) {
            return `cutouts[${i}].openSides[${k}].widthMm must be a number of at least ${MIN_OPEN_SIDE_WIDTH_MM}`;
          }
          if (entry.tunnel !== undefined && typeof entry.tunnel !== 'boolean') {
            return `cutouts[${i}].openSides[${k}].tunnel must be boolean`;
          }
        }
      }
    }
    // Socket fields drive geometry the client regenerates, but `labelIcon`
    // also selects a silhouette by name, so it is checked against the same
    // allowlist the compartment icons use rather than trusted as a string.
    if (
      c.labelMode !== undefined &&
      !VALID_CUTOUT_LABEL_MODES.includes(c.labelMode as (typeof VALID_CUTOUT_LABEL_MODES)[number])
    ) {
      return `cutouts[${i}].labelMode must be one of: ${VALID_CUTOUT_LABEL_MODES.join(', ')}`;
    }
    if (
      c.labelPlateWidthU !== undefined &&
      !VALID_LABEL_PLATE_WIDTHS.includes(c.labelPlateWidthU as number)
    ) {
      return `cutouts[${i}].labelPlateWidthU must be one of: ${VALID_LABEL_PLATE_WIDTHS.join(', ')}`;
    }
    if (c.labelIcon !== undefined && !VALID_LABEL_PLATE_ICONS.includes(c.labelIcon as string)) {
      return `cutouts[${i}].labelIcon is not a known plate icon`;
    }
    // Group ancestry. Entries are ids the client mints, so they are checked for
    // shape and count only; the client reconciles members that disagree and
    // strips a boolean group used as a container at load. An unbounded array
    // would still ride into storage, which is what this bounds.
    if (c.parentGroups !== undefined) {
      if (!Array.isArray(c.parentGroups)) return `cutouts[${i}].parentGroups must be an array`;
      if (c.parentGroups.length > CONSTRAINTS.MAX_PARENT_GROUPS) {
        return `cutouts[${i}].parentGroups must have at most ${CONSTRAINTS.MAX_PARENT_GROUPS} entries`;
      }
      for (let k = 0; k < c.parentGroups.length; k++) {
        const entry = (c.parentGroups as unknown[])[k];
        if (!isString(entry) || entry.length === 0 || entry.length > 64) {
          return `cutouts[${i}].parentGroups[${k}] must be a non-empty string (max 64 chars)`;
        }
      }
    }
    // Per-copy repeat labels. Every entry is engraved text, so this is bounded
    // the way `label.rowTexts` is: a repeat cannot exceed MAX_ARRAY_INSTANCES
    // copies, and each caption is one line of the same length the editor caps.
    const array = c.array;
    if (isObject(array) && array.labels !== undefined) {
      if (!Array.isArray(array.labels)) {
        return `cutouts[${i}].array.labels must be an array`;
      }
      if (array.labels.length > CONSTRAINTS.MAX_ARRAY_INSTANCES) {
        return `cutouts[${i}].array.labels length must not exceed ${CONSTRAINTS.MAX_ARRAY_INSTANCES}`;
      }
      for (let k = 0; k < array.labels.length; k++) {
        const entry = array.labels[k] as unknown;
        if (!isString(entry)) {
          return `cutouts[${i}].array.labels[${k}] must be a string`;
        }
        if (entry.length > LABEL_TEXT_MAX_LENGTH) {
          return `cutouts[${i}].array.labels[${k}] must not exceed ${LABEL_TEXT_MAX_LENGTH} characters`;
        }
      }
    }
  }
  return null;
}

const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

// oxlint-disable-next-line no-control-regex -- reject control chars in user-supplied asset names/ids
const CONTROL_CHARS_REGEX = /[\u0000-\u001f\u007f]/;

const ALLOWED_MESH_ASSET_KEYS = new Set(['name', 'data', 'triangleCount', 'sizeMm', 'outlines']);
/** MIRROR: the fields of `MeshAssetRef` in `src/shared/generation/meshAsset.ts`. */
const ALLOWED_MESH_REF_KEYS = new Set(['name', 'hash', 'triangleCount', 'sizeMm', 'bytes']);

/**
 * Display names for cutout groups. Keyed by group id, so both halves are
 * user-reachable strings and both are bounded; the client GCs entries whose
 * group is gone, but a crafted payload can carry any keys it likes.
 */
export function validateCutoutGroupNames(value: unknown): string | null {
  if (value === undefined) return null;
  if (!isObject(value)) return 'cutoutGroupNames must be an object';
  const entries = Object.entries(value);
  if (entries.length > CONSTRAINTS.MAX_CUTOUT_GROUP_NAMES) {
    return `cutoutGroupNames must have at most ${CONSTRAINTS.MAX_CUTOUT_GROUP_NAMES} entries`;
  }
  for (const [id, name] of entries) {
    if (id.length === 0 || id.length > 64 || CONTROL_CHARS_REGEX.test(id)) {
      return 'cutoutGroupNames keys must be clean strings (max 64 chars)';
    }
    if (!isString(name) || name.length > CONSTRAINTS.MAX_GROUP_NAME_LENGTH) {
      return `cutoutGroupNames.${id} must be a string (max ${CONSTRAINTS.MAX_GROUP_NAME_LENGTH} chars)`;
    }
    if (CONTROL_CHARS_REGEX.test(name)) {
      return `cutoutGroupNames.${id} must not contain control characters`;
    }
  }
  return null;
}

/** Tells a ref from an inline asset the way the client's `isMeshAssetRef` does. */
export function isMeshRef(asset: Record<string, unknown>): boolean {
  return 'hash' in asset;
}

/** The hash of every ref in a `meshAssets` map that passed {@link validateMeshAssets}. */
export function meshRefHashes(meshAssets: unknown): string[] {
  if (!isObject(meshAssets)) return [];
  return Object.values(meshAssets).flatMap((asset) =>
    isObject(asset) && isMeshRef(asset) && isString(asset.hash) ? [asset.hash] : []
  );
}

/**
 * One mesh asset, its errors reported under `path`. With `allowRefs` it may
 * instead name a stored mesh file by hash. This checks a ref's shape only;
 * whether the account holds the file is the caller's check, since it needs
 * Redis.
 */
export function validateMeshAsset(
  assetRaw: unknown,
  path: string,
  allowRefs: boolean
): string | null {
  if (!isObject(assetRaw)) return `${path} must be an object`;
  const ref = allowRefs && isMeshRef(assetRaw);
  const allowedKeys = ref ? ALLOWED_MESH_REF_KEYS : ALLOWED_MESH_ASSET_KEYS;
  for (const key of Object.keys(assetRaw)) {
    if (!allowedKeys.has(key)) return `${path} has unknown key: ${key}`;
  }
  const a = assetRaw;
  if (
    !isString(a.name) ||
    a.name.length === 0 ||
    a.name.length > CONSTRAINTS.MAX_MESH_NAME_LENGTH ||
    CONTROL_CHARS_REGEX.test(a.name)
  ) {
    return `${path}.name must be a clean string (max ${CONSTRAINTS.MAX_MESH_NAME_LENGTH} chars)`;
  }
  if (ref) {
    if (!isMeshHash(a.hash)) return `${path}.hash must be a lowercase hex SHA-256`;
  } else if (
    !isString(a.data) ||
    a.data.length === 0 ||
    a.data.length > CONSTRAINTS.MAX_MESH_DATA_LENGTH ||
    !BASE64_REGEX.test(a.data)
  ) {
    return `${path}.data must be base64 (max ${CONSTRAINTS.MAX_MESH_DATA_LENGTH} chars)`;
  }
  if (
    !isNumber(a.triangleCount) ||
    !Number.isInteger(a.triangleCount) ||
    !inRange(a.triangleCount, 1, CONSTRAINTS.MAX_MESH_ASSET_TRIANGLES)
  ) {
    return `${path}.triangleCount must be an integer in [1, ${CONSTRAINTS.MAX_MESH_ASSET_TRIANGLES}]`;
  }
  if (!isObject(a.sizeMm)) return `${path}.sizeMm must be an object`;
  for (const axis of ['x', 'y', 'z'] as const) {
    const v = a.sizeMm[axis];
    if (!isNumber(v) || v <= 0 || v > CONSTRAINTS.MAX_MESH_SIZE_MM) {
      return `${path}.sizeMm.${axis} must be in (0, ${CONSTRAINTS.MAX_MESH_SIZE_MM}]`;
    }
  }
  if (ref) {
    if (
      !isNumber(a.bytes) ||
      !Number.isInteger(a.bytes) ||
      !inRange(a.bytes, 1, MAX_MESH_UPLOAD_BYTES)
    ) {
      return `${path}.bytes must be an integer in [1, ${MAX_MESH_UPLOAD_BYTES}]`;
    }
    return null;
  }
  if (!Array.isArray(a.outlines) || a.outlines.length === 0) {
    return `${path}.outlines must be a non-empty array`;
  }
  let totalPoints = 0;
  for (const ring of a.outlines) {
    if (!Array.isArray(ring) || ring.length < 3) {
      return `${path}.outlines rings need at least 3 points`;
    }
    totalPoints += ring.length;
    for (const point of ring) {
      if (
        !isObject(point) ||
        !isNumber(point.x) ||
        !isNumber(point.y) ||
        Math.abs(point.x) > CONSTRAINTS.MAX_MESH_SIZE_MM ||
        Math.abs(point.y) > CONSTRAINTS.MAX_MESH_SIZE_MM
      ) {
        return `${path}.outlines points must be finite {x, y} within ±${CONSTRAINTS.MAX_MESH_SIZE_MM}mm`;
      }
    }
  }
  if (totalPoints > CONSTRAINTS.MAX_MESH_OUTLINE_POINTS) {
    return `${path}.outlines exceed ${CONSTRAINTS.MAX_MESH_OUTLINE_POINTS} total points`;
  }
  return null;
}

/**
 * Validate the mesh imprint asset map (STL imports). The mesh geometry itself
 * is regenerated client-side from the compressed data, but a crafted blob
 * could smuggle megabytes of junk or orphan references, so structure, caps,
 * and cutout cross-references are all enforced here.
 *
 * With `allowRefs`, an entry may instead name a stored mesh file by hash
 * ({@link validateMeshAsset}).
 */
export function validateMeshAssets(
  value: unknown,
  cutouts: unknown,
  allowRefs = false
): string | null {
  const meshCutoutIds: { index: number; meshId: unknown }[] = [];
  if (Array.isArray(cutouts)) {
    for (let i = 0; i < cutouts.length; i++) {
      const c: unknown = cutouts[i];
      if (isObject(c) && c.shape === 'mesh') meshCutoutIds.push({ index: i, meshId: c.meshId });
    }
  }

  if (value === undefined) {
    return meshCutoutIds.length > 0
      ? `cutouts[${meshCutoutIds[0].index}] has shape 'mesh' but meshAssets is missing`
      : null;
  }
  if (!isObject(value)) return 'meshAssets must be an object';

  const entries = Object.entries(value);
  let totalTriangles = 0;
  for (const [id, assetRaw] of entries) {
    if (id.length === 0 || id.length > 64 || CONTROL_CHARS_REGEX.test(id)) {
      return 'meshAssets keys must be non-empty strings (max 64 chars)';
    }
    const assetError = validateMeshAsset(assetRaw, `meshAssets.${id}`, allowRefs);
    if (assetError) return assetError;
    totalTriangles += (assetRaw as { triangleCount: number }).triangleCount;
    if (totalTriangles > CONSTRAINTS.MAX_MESH_TRIANGLES_TOTAL) {
      return `meshAssets declare more than ${CONSTRAINTS.MAX_MESH_TRIANGLES_TOTAL} triangles in total`;
    }
  }

  for (const { index, meshId } of meshCutoutIds) {
    if (!isString(meshId) || !(meshId in value)) {
      return `cutouts[${index}].meshId must reference an entry in meshAssets`;
    }
  }

  // Reverse check: every stored asset must be referenced by a mesh cutout.
  // The client GCs assets when their last reference is deleted, so a legit
  // payload never carries orphans — but a crafted one could use them to claim
  // the raised mesh payload cap while shipping no mesh functionality at all.
  const referencedIds = new Set(meshCutoutIds.map((c) => c.meshId));
  for (const [id] of entries) {
    if (!referencedIds.has(id)) {
      return `meshAssets.${id} is not referenced by any mesh cutout`;
    }
  }
  return null;
}
