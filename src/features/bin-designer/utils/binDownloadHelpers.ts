/**
 * Helpers extracted from `useExport.ts` to keep the hook under the project's
 * 500-line cap. These are pure functions that translate between worker output
 * (STL ArrayBuffers + face groups) and concrete download formats (3MF, STEP,
 * STL ZIP). They have no dependency on React or store state — callers pass in
 * whatever they need.
 */

import { formatPieceDisplayName } from './binDownloadNaming';
export { formatPieceDisplayName, buildReportIssueUrl } from './binDownloadNaming';
import { isErr, getUserMessage } from '@/core/result';
import { export3MF, export3MFMultiObject } from '@/shared/generation/export';
import type {
  ThreeMFColorConfig,
  ThreeMFObject,
  ThreeMFPrintSettings,
} from '@/shared/generation/export';
import { parseSTLBinary } from '@/features/bin-designer/utils/stlParser';
import { buildTriangleMaterialIndices } from '@/features/bin-designer/utils/materialMapping';
import { assemblyColorFrame } from '@/features/bin-designer/utils/colorFrame';
import { enumerateCutoutColorUnits } from '@/shared/generation/cutoutColorUnits';
import { planCompartmentColors } from '@/features/bin-designer/utils/compartmentColorUnits';
import { isMultiColorDesign } from '@/features/bin-designer/utils/multiColorDesign';
import {
  computeActiveZones,
  getZoneColor,
  normalizeHex,
  resolveColorMapping,
} from '@/features/bin-designer/types/featureColors';
import type { ColorZone } from '@/features/bin-designer/types/featureColors';
import { classifyLidTriangles } from '@/features/bin-designer/utils/lidColorGroups';
import {
  extendLipAcrossCutFaces,
  lipColorDiffersFromBody,
} from '@/features/bin-designer/utils/splitCutFaceLip';
import type { FaceGroupData, LabelTextOverflow } from '@/shared/types/generation';
import { packagePiecesAsZip } from '@/shared/generation/zipExport';
import { BIN_PIECE_LABEL, FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import type { BinParams, ExportFileFormat } from '@/features/bin-designer/types';
import type { CombinedExportResult } from '@/shared/generation/bridge';
import { isLidPiece, selectBinParts } from '@/features/bin-designer/utils/binExportParts';
import type { BinExportParts } from '@/features/bin-designer/utils/binExportParts';

/**
 * Convert a single STL piece into a 3MF Blob. Throws on malformed STL input
 * (the pipeline should never produce one — but the worker boundary is a real
 * place for shape drift, so the parse is checked).
 *
 * `applyMultiColor` controls whether multi-color material indices are
 * computed; callers want this on for the bin piece and off for ancillary
 * pieces (dividers, lid).
 */
export function buildSinglePiece3MF(
  pieceData: ArrayBuffer,
  faceGroups: CombinedExportResult['faceGroups'],
  params: BinParams,
  modelName: string,
  threeMFPrintSettings: ThreeMFPrintSettings,
  applyMultiColor: boolean
): Blob {
  const object = buildSinglePiece3MFObject(
    pieceData,
    faceGroups,
    params,
    modelName,
    applyMultiColor
  );
  return export3MF(object.vertices, object.normals, {
    name: modelName,
    colorConfig: object.colorConfig,
    printSettings: threeMFPrintSettings,
  });
}

/**
 * The coloured mesh behind {@link buildSinglePiece3MF}, before it is sealed
 * into a file. Exposed so a whole-layout PROJECT export can carry the same
 * `colorConfig` into a shared multi-plate file instead of re-deriving it (or,
 * worse, shipping the part uncoloured).
 */
export function buildSinglePiece3MFObject(
  pieceData: ArrayBuffer,
  faceGroups: CombinedExportResult['faceGroups'],
  params: BinParams,
  modelName: string,
  applyMultiColor: boolean
): ThreeMFObject {
  const parseResult = parseSTLBinary(pieceData);
  if (isErr(parseResult)) {
    throw new Error(getUserMessage(parseResult.error));
  }
  let { vertices, normals } = parseResult.value;

  let colorConfig: ThreeMFColorConfig | undefined;
  if (applyMultiColor && isMultiColorDesign(params) && faceGroups) {
    const triangleCount = vertices.length / 9;
    const mapping = buildTriangleMaterialIndices(
      faceGroups,
      params.featureColors,
      triangleCount,
      vertices,
      computeActiveZones(params),
      enumerateCutoutColorUnits(params.cutouts),
      planCompartmentColors(params)
    );
    if (mapping) {
      colorConfig = mapping.config;
      // A split lip grid re-tessellates the lip; use the replacement geometry
      // so triangle count matches the per-triangle paint_color indices.
      if (mapping.vertices && mapping.normals) {
        vertices = mapping.vertices;
        normals = mapping.normals;
      }
    }
  }

  return { vertices, normals, name: modelName, colorConfig };
}

/** A divider, whole or one of the `-part-N` pieces a long divider is cut into for the bed. */
const DIVIDER_LABEL = /^divider-(horizontal|vertical)(-part-\d+)?$/;

const SLIDE_TRAY_LABEL = /^slide-tray(-part-\d+)?$/;
const KNIFE_REST_LABEL = /^knife-rest(-part-\d+)?$/;

/** Map ancillary piece label → the ColorZone whose color paints the piece. */
function pieceZone(label: string): ColorZone | null {
  // The glue-on baseplate is part of the lid assembly, so it takes the lid color.
  if (isLidPiece(label)) return 'lid';
  if (DIVIDER_LABEL.test(label)) return 'dividers';
  // The feet are the bin's base, printed separately, so they take the Base
  // colour rather than falling through to the default material. The knife
  // block's handle rest has no zone of its own and stands on the same
  // baseplate, so it takes Base too rather than the default material.
  if (label === 'feet' || KNIFE_REST_LABEL.test(label) || label === 'slant-support') return 'base';
  return null;
}

/** Labels laid out in a row to the right of the bin in multi-object 3MF. */
function isSideLaidOutPiece(label: string): boolean {
  // Every piece that is a separate PRINT is laid out beside the bin rather than
  // left in the frame it was built in. The tray would otherwise overlap the
  // cavity it rides in; the feet, whose export frame starts at the first foot's
  // own origin, would sit inside the bin's floor band; the handle rest is
  // exported centred on itself, so it would land inside the block.
  return (
    isLidPiece(label) ||
    SLIDE_TRAY_LABEL.test(label) ||
    label === 'feet' ||
    KNIFE_REST_LABEL.test(label) ||
    label === 'slant-support'
  );
}

/** Bounding box of a flat [x,y,z,x,y,z,...] STL vertex array. */
interface FlatBBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}
function flatBBox(vertices: Float32Array): FlatBBox {
  let minX = Infinity,
    maxX = -Infinity;
  let minY = Infinity,
    maxY = -Infinity;
  let minZ = Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i];
    const y = vertices[i + 1];
    const z = vertices[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

const PRINT_LAYOUT_GAP_MM = 5;

/**
 * Lay out an ancillary piece (lid, glue-on baseplate) in a row to the right of
 * the bin. Each piece arrives already in print orientation — `exportLidPieces`
 * orients (or leaves) it print-ready — so this only does the
 * layout: align floors, center the piece's Y on the bin's, and slide it
 * `PRINT_LAYOUT_GAP_MM` right of `cursorX` so the unified centering in
 * `build3MFMultiObjectBuffer` doesn't land pieces stacked at the same XY
 * (discussion bug #4). Returns the piece's new right edge so the next
 * ancillary piece slots beside it instead of overlapping.
 */
function layoutPieceRightOf(
  vertices: Float32Array,
  normals: Float32Array,
  binBBox: FlatBBox,
  cursorX: number
): { vertices: Float32Array; normals: Float32Array; nextCursorX: number } {
  const bbox = flatBBox(vertices);
  const binCy = (binBBox.minY + binBBox.maxY) / 2;
  const cy = (bbox.minY + bbox.maxY) / 2;
  const tx = cursorX + PRINT_LAYOUT_GAP_MM - bbox.minX;
  const ty = binCy - cy;
  const tz = binBBox.minZ - bbox.minZ;

  const v = new Float32Array(vertices.length);
  for (let i = 0; i < vertices.length; i += 3) {
    v[i] = vertices[i] + tx;
    v[i + 1] = vertices[i + 1] + ty;
    v[i + 2] = vertices[i + 2] + tz;
  }
  const width = bbox.maxX - bbox.minX;
  return { vertices: v, normals, nextCursorX: cursorX + PRINT_LAYOUT_GAP_MM + width };
}

/**
 * Build a uniform-color colorConfig for an ancillary piece (lid or divider).
 * Materials match the bin's palette so `unifyColorConfigs` takes its no-remap
 * fast path and slot indices line up across all objects in the 3MF.
 */
function uniformColorConfig(
  zone: ColorZone,
  featureColors: BinParams['featureColors'],
  triangleCount: number
): ThreeMFColorConfig {
  const { colors, colorToIndex } = resolveColorMapping(featureColors);
  const slot = colorToIndex.get(normalizeHex(getZoneColor(featureColors, zone))) ?? 0;
  return {
    materials: colors.map((c) => ({ color: c })),
    triangleMaterialIndices: new Array(triangleCount).fill(slot),
  };
}

/**
 * Per-triangle material indices for the LID piece, from the same
 * `classifyLidTriangles` rule the preview uses: glyphs take the Text colour,
 * the stack grid its `lidLip` cell, the rest the flat `lid` colour.
 *
 * Returns null when every triangle lands on the lid colour, so the caller keeps
 * the cheaper whole-object uniform config.
 *
 * NB: the export path flips most lids for printing (`orientForPrint`), so bands
 * are derived from the lip's OWN Z extent via `computeLipGeom` rather than from
 * world Z. Band 0 therefore tracks the lip's printed-down end, which matches how
 * the bin lip's bands are derived and keeps preview and export consistent.
 */
function lidColorConfig(
  featureColors: BinParams['featureColors'],
  faceGroups: readonly FaceGroupData[],
  triangleCount: number,
  vertices: Float32Array
): ThreeMFColorConfig | null {
  const getTriangle = (t: number): Float32Array => vertices.subarray(t * 9, t * 9 + 9);
  const zones = classifyLidTriangles(faceGroups, triangleCount, getTriangle, featureColors);

  const { colors, colorToIndex } = resolveColorMapping(featureColors);
  const lidSlot = colorToIndex.get(normalizeHex(getZoneColor(featureColors, 'lid'))) ?? 0;
  const slotByZone = new Map<ColorZone, number>();
  const slotOf = (zone: ColorZone): number => {
    let slot = slotByZone.get(zone);
    if (slot === undefined) {
      slot = colorToIndex.get(normalizeHex(getZoneColor(featureColors, zone))) ?? lidSlot;
      slotByZone.set(zone, slot);
    }
    return slot;
  };
  const indices = zones.map(slotOf);
  if (indices.every((slot) => slot === lidSlot)) return null;
  return { materials: colors.map((c) => ({ color: c })), triangleMaterialIndices: indices };
}

/**
 * Color for a piece printed beside the bin (lid, dividers, feet). The lid gets
 * per-triangle paint when the worker sent its face groups and some of them
 * (text, a lip grid) differ from the lid colour; everything else stays on the
 * cheaper uniform slot. The face groups index the lid's own triangles, so the
 * separate stack plate, which shares the lid zone, stays uniform. Undefined
 * for a piece with no zone of its own.
 */
function companionColorConfig(
  label: string,
  vertices: Float32Array,
  params: BinParams,
  lidFaceGroups: readonly FaceGroupData[] | undefined
): ThreeMFColorConfig | undefined {
  const zone = pieceZone(label);
  if (zone === null) return undefined;
  const triangleCount = vertices.length / 9;
  return (
    (label === 'lid' && lidFaceGroups
      ? lidColorConfig(params.featureColors, lidFaceGroups, triangleCount, vertices)
      : null) ?? uniformColorConfig(zone, params.featureColors, triangleCount)
  );
}

/**
 * Convert a multi-piece combined export into a single 3MF Blob with named
 * objects. The first piece (bin) gets per-triangle multi-color material
 * indices; the lid and dividers ship with a uniform color slot drawn from
 * `featureColors.lid` / `featureColors.dividers` so a multi-color print
 * actually swaps filaments between body and lid/divider in the slicer.
 */
export function buildMultiObject3MF(
  pieces: CombinedExportResult['pieces'],
  faceGroups: CombinedExportResult['faceGroups'],
  params: BinParams,
  modelName: string,
  threeMFPrintSettings: ThreeMFPrintSettings,
  lidFaceGroups?: CombinedExportResult['lidFaceGroups']
): Blob {
  return export3MFMultiObject(
    buildMultiObject3MFObjects(pieces, faceGroups, params, lidFaceGroups),
    { name: modelName, printSettings: threeMFPrintSettings }
  );
}

/**
 * The coloured objects behind {@link buildMultiObject3MF}, before they are
 * sealed into a file. Exposed for the same reason as
 * {@link buildSinglePiece3MFObject}: a whole-layout PROJECT export packs these
 * onto build plates itself, and re-deriving the colour mapping there would
 * duplicate the zone/cutout logic that lives here.
 */
export function buildMultiObject3MFObjects(
  pieces: CombinedExportResult['pieces'],
  faceGroups: CombinedExportResult['faceGroups'],
  params: BinParams,
  lidFaceGroups?: CombinedExportResult['lidFaceGroups']
): ThreeMFObject[] {
  const objects: ThreeMFObject[] = [];
  const multiColorEnabled: boolean = isMultiColorDesign(params);
  let binBBox: FlatBBox | null = null;
  // Running right edge for side-laid-out pieces (lid, baseplate), so multiple
  // ancillary pieces form a row instead of stacking on the bin.
  let layoutCursorX: number | null = null;
  // Bin short-circuits to single-color when every active zone matches body;
  // ancillary pieces must stay in lockstep or `anyHasColors` in
  // `build3MFMultiObjectBuffer` would emit Bambu metadata for a file that
  // is functionally single-color.
  let binHasColorConfig = false;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const parseResult = parseSTLBinary(piece.data);
    if (isErr(parseResult)) {
      throw new Error(getUserMessage(parseResult.error));
    }

    let { vertices, normals } = parseResult.value;
    if (i === 0) {
      binBBox = flatBBox(vertices);
      layoutCursorX = binBBox.maxX;
    } else if (isSideLaidOutPiece(piece.label) && binBBox !== null && layoutCursorX !== null) {
      const laid = layoutPieceRightOf(vertices, normals, binBBox, layoutCursorX);
      vertices = laid.vertices;
      normals = laid.normals;
      layoutCursorX = laid.nextCursorX;
    }

    let colorConfig: ThreeMFColorConfig | undefined;
    if (i === 0 && multiColorEnabled && faceGroups) {
      const triangleCount = vertices.length / 9;
      const mapping = buildTriangleMaterialIndices(
        faceGroups,
        params.featureColors,
        triangleCount,
        vertices,
        computeActiveZones(params),
        enumerateCutoutColorUnits(params.cutouts),
        // Compartment colours are classified by POSITION, so they are only
        // meaningful while the mesh is still in the bin's own frame. The
        // combined export always hands the whole bin over as that piece; a split
        // piece is re-centred on itself (`splitBinBuilder` translates by
        // `-pieceCenter`), which would land every probe in the wrong cell. A
        // cutout tag rides the triangle and survives that, which is exactly why
        // it needs no such guard.
        piece.label === BIN_PIECE_LABEL ? planCompartmentColors(params) : null
      );
      if (mapping) {
        colorConfig = mapping.config;
        // Split lip grid → use the re-tessellated geometry so the bin object's
        // triangle count matches its per-triangle paint_color indices.
        if (mapping.vertices && mapping.normals) {
          vertices = mapping.vertices;
          normals = mapping.normals;
        }
      }
      binHasColorConfig = colorConfig !== undefined;
    } else if (i > 0 && multiColorEnabled && binHasColorConfig) {
      colorConfig = companionColorConfig(piece.label, vertices, params, lidFaceGroups);
    }

    objects.push({
      vertices,
      normals,
      name: formatPieceDisplayName(piece.label, params),
      colorConfig,
    });
  }

  return objects;
}

/**
 * Build a downloadable blob + filename for a combined-export result. STL
 * single-piece returns the raw STL; multi-piece returns a ZIP. STEP wraps
 * the single compound piece. 3MF is delegated to the dedicated builders.
 *
 * Pulled out of `useExport.ts` to keep that file under the 500-line cap.
 */
export function buildBinDownloadPayload(
  format: ExportFileFormat,
  exported: CombinedExportResult,
  params: BinParams,
  fileName: string,
  threeMFContext: { modelName: string; threeMFPrintSettings: ThreeMFPrintSettings } | null,
  parts: BinExportParts = 'all'
): { blob: Blob; downloadName: string } {
  if (parts === 'lid') {
    return buildLidDownloadPayload(format, exported, params, fileName, threeMFContext);
  }
  const result =
    parts === 'all' ? exported : { ...exported, pieces: selectBinParts(exported.pieces, parts) };
  if (format === '3mf') {
    if (!threeMFContext) throw new Error('3MF context required for 3MF export');
    if (result.pieces.length === 1) {
      const blob = buildSinglePiece3MF(
        result.pieces[0].data,
        result.faceGroups,
        params,
        threeMFContext.modelName,
        threeMFContext.threeMFPrintSettings,
        true
      );
      return { blob, downloadName: fileName };
    }
    const blob = buildMultiObject3MF(
      result.pieces,
      result.faceGroups,
      params,
      threeMFContext.modelName,
      threeMFContext.threeMFPrintSettings,
      result.lidFaceGroups
    );
    return { blob, downloadName: fileName };
  }

  return meshFilesPayload(format, result.pieces, fileName);
}

function meshFilesPayload(
  format: 'stl' | 'step',
  pieces: CombinedExportResult['pieces'],
  fileName: string
): { blob: Blob; downloadName: string } {
  if (pieces.length === 1) {
    const blob = new Blob([pieces[0].data], { type: FORMAT_MIME_TYPES[format] });
    return { blob, downloadName: fileName };
  }
  const extension = `.${format}`;
  const baseName = fileName.endsWith(extension) ? fileName.slice(0, -extension.length) : fileName;
  const zip = packagePiecesAsZip(
    pieces.map(({ data, label }) => ({ data, label })),
    baseName,
    extension
  );
  return { blob: zip, downloadName: `${baseName}.zip` };
}

function buildLidDownloadPayload(
  format: ExportFileFormat,
  result: CombinedExportResult,
  params: BinParams,
  fileName: string,
  threeMFContext: { modelName: string; threeMFPrintSettings: ThreeMFPrintSettings } | null
): { blob: Blob; downloadName: string } {
  const pieces = selectBinParts(result.pieces, 'lid');
  if (pieces.length === 0) throw new Error('The design has no lid to export');
  const dot = fileName.lastIndexOf('.');
  const lidFileName =
    dot > 0 ? `${fileName.slice(0, dot)}_lid${fileName.slice(dot)}` : `${fileName}_lid`;
  if (format !== '3mf') return meshFilesPayload(format, pieces, lidFileName);

  if (!threeMFContext) throw new Error('3MF context required for 3MF export');
  const multiColor = isMultiColorDesign(params);
  const objects: ThreeMFObject[] = [];
  let anchor: FlatBBox | null = null;
  let cursorX = 0;
  for (const piece of pieces) {
    const parseResult = parseSTLBinary(piece.data);
    if (isErr(parseResult)) throw new Error(getUserMessage(parseResult.error));
    let { vertices, normals } = parseResult.value;
    if (anchor === null) {
      anchor = flatBBox(vertices);
      cursorX = anchor.maxX;
    } else {
      const laid = layoutPieceRightOf(vertices, normals, anchor, cursorX);
      vertices = laid.vertices;
      normals = laid.normals;
      cursorX = laid.nextCursorX;
    }
    objects.push({
      vertices,
      normals,
      name: formatPieceDisplayName(piece.label, params),
      colorConfig: multiColor
        ? companionColorConfig(piece.label, vertices, params, result.lidFaceGroups)
        : undefined,
    });
  }
  const blob = export3MFMultiObject(objects, {
    name: threeMFContext.modelName,
    printSettings: threeMFContext.threeMFPrintSettings,
  });
  return { blob, downloadName: lidFileName };
}

/** What a split export hands the 3MF packaging: the bin's pieces plus its companions. */
export interface SplitExportParts {
  readonly binPieces: ReadonlyArray<{
    readonly data: ArrayBuffer;
    readonly label: string;
    readonly faceGroups?: readonly FaceGroupData[];
  }>;
  /** Lid, dividers and other extras from a combined export, bin excluded. */
  readonly companionPieces: ReadonlyArray<{ readonly data: ArrayBuffer; readonly label: string }>;
  readonly lidFaceGroups?: readonly FaceGroupData[];
  readonly labelTextOverflow?: readonly LabelTextOverflow[];
  readonly floorTextOmitted?: true;
}

export interface SplitExportOptions {
  readonly extendLipColorAcrossCuts?: boolean;
}

/**
 * The colored 3MF objects for a split export, one per piece, each named by its
 * label. A multi-color design colors every bin piece as the unsplit bin would
 * be: the lip footprint and accent planes are measured once over all the
 * pieces (see `assemblyColorFrame`), and the pieces stay in the bin's own
 * frame, so compartment colors land in the right cells. Companion pieces take
 * their zone colors as they do in a whole-bin export.
 */
export function buildSplit3MFObjects(
  parts: SplitExportParts,
  params: BinParams,
  options: SplitExportOptions = {}
): ThreeMFObject[] {
  const parse = (data: ArrayBuffer) => {
    const parseResult = parseSTLBinary(data);
    if (isErr(parseResult)) throw new Error(getUserMessage(parseResult.error));
    return parseResult.value;
  };
  const bins = parts.binPieces.map((piece) => ({ ...piece, mesh: parse(piece.data) }));

  const multiColor =
    isMultiColorDesign(params) && bins.length > 0 && bins.every((b) => b.faceGroups);
  const frame = multiColor
    ? assemblyColorFrame(
        bins.map((b) => ({ vertices: b.mesh.vertices, faceGroups: b.faceGroups ?? [] })),
        params.featureColors
      )
    : null;
  const activeZones = computeActiveZones(params);
  const cutoutUnits = enumerateCutoutColorUnits(params.cutouts);
  const compartmentPlan = planCompartmentColors(params);

  const pieceMeshes = bins.map((b) => ({ ...b.mesh, faceGroups: b.faceGroups ?? [] }));
  const lipGeom = frame?.lipGeom ?? null;
  const colored =
    options.extendLipColorAcrossCuts === true &&
    lipGeom !== null &&
    bins.length > 1 &&
    lipColorDiffersFromBody(params.featureColors)
      ? extendLipAcrossCutFaces(pieceMeshes, lipGeom)
      : pieceMeshes;

  const objects: ThreeMFObject[] = [];
  let binHasColorConfig = false;
  for (const [i, bin] of bins.entries()) {
    let { vertices, normals } = colored[i];
    let colorConfig: ThreeMFColorConfig | undefined;
    if (frame && bin.faceGroups) {
      const mapping = buildTriangleMaterialIndices(
        colored[i].faceGroups,
        params.featureColors,
        vertices.length / 9,
        vertices,
        activeZones,
        cutoutUnits,
        compartmentPlan,
        frame
      );
      if (mapping) {
        colorConfig = mapping.config;
        if (mapping.vertices && mapping.normals) {
          vertices = mapping.vertices;
          normals = mapping.normals;
        }
      }
    }
    binHasColorConfig ||= colorConfig !== undefined;
    objects.push({ vertices, normals, name: bin.label, colorConfig });
  }
  // Lockstep with the bin, as in `buildMultiObject3MFObjects`: a single-color
  // bin keeps its companions single-color too.
  for (const companion of parts.companionPieces) {
    const { vertices, normals } = parse(companion.data);
    const colorConfig = binHasColorConfig
      ? companionColorConfig(companion.label, vertices, params, parts.lidFaceGroups)
      : undefined;
    objects.push({ vertices, normals, name: companion.label, colorConfig });
  }
  return objects;
}

/**
 * Write each object of {@link buildSplit3MFObjects} as its own 3MF file, so the
 * caller can ZIP them in one step. Each file keeps its piece's colors. The
 * multi-object writer, with one object, adds the base-extruder sidecar that
 * BambuStudio and OrcaSlicer need to put a uniform lid or divider on its
 * filament.
 */
export async function buildSplit3MFPieces(
  parts: SplitExportParts,
  params: BinParams,
  baseName: string,
  threeMFPrintSettings: ThreeMFPrintSettings,
  options: SplitExportOptions = {}
): Promise<{ data: ArrayBuffer; label: string }[]> {
  const converted: { data: ArrayBuffer; label: string }[] = [];
  for (const object of buildSplit3MFObjects(parts, params, options)) {
    const name = `${baseName}_${object.name}`;
    const blob = export3MFMultiObject([{ ...object, name }], {
      name,
      printSettings: threeMFPrintSettings,
    });
    converted.push({ data: await blob.arrayBuffer(), label: object.name });
  }
  return converted;
}
