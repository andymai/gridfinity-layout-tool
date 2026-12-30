/**
 * Split lip triangles along the active color-grid seam planes so every
 * color boundary is geometrically exact (no triangle-quantized zigzag).
 *
 * The lip is partitioned by XY corner quadrant × Z height band. Every
 * triangle that straddles an active plane (`y=cy` front/back, `x=cx`
 * left/right, and the band `z` planes) is clipped into sub-triangles that each
 * lie wholly on one side; only lip pieces take a cell color. The result
 * is a flat (non-indexed) position buffer plus a per-output-triangle zone
 * array — the single source of truth shared by the 3D preview and the 3MF
 * exporter, so they color identically.
 *
 * Pure: no Three.js / DOM. Format-agnostic via a `getTriangle` accessor.
 */

import { FeatureTag } from '@/shared/types/generation';
import type { FaceGroupData } from '@/shared/types/generation';
import { classifyLipCell, lipColorFloorActive, type LipGeom } from './lipCornerClassifier';
import { featureTagToColorZone } from '../types/featureColors';
import type { ColorZone, LipAxisCount } from '../types/featureColors';

/** Flat triangle: [x0,y0,z0, x1,y1,z1, x2,y2,z2]. */
type Tri = readonly number[];
type Vec3 = readonly [number, number, number];

export interface LipSplitInput {
  readonly triangleCount: number;
  readonly faceGroups: readonly FaceGroupData[];
  /** Returns the 9 position floats of triangle `i` (in triangle order). */
  readonly getTriangle: (i: number) => Tri;
  /** Lip footprint geometry, or null when the bin has no stacking lip (a
   *  top-accent-only cut still needs to run). */
  readonly geom: LipGeom | null;
  readonly counts: { readonly corners: LipAxisCount; readonly bands: LipAxisCount };
  /** Clip LIP triangles along the quadrant×band seam planes. Defaults to true
   *  (the historic behavior); pass false when only the top-accent cut applies. */
  readonly splitLipGrid?: boolean;
  /** Horizontal cut plane: geometry with a centroid above this Z becomes the
   *  top-accent zone, overriding every zone but text. Null disables the cut. */
  readonly topAccentCutZ?: number | null;
  /** The mirror plane: a centroid at or below this Z becomes the bottom-accent
   *  zone. Already clamped against `topAccentCutZ` by `accentCutPlanes`, so the
   *  two never claim the same piece. Null disables the cut. */
  readonly bottomAccentCutZ?: number | null;
  /** `FeatureColorConfig.labelSupportsInLabelColor`: where LABEL_SUPPORT goes. */
  readonly labelSupportsInLabelColor?: boolean;
}

export interface LipSplitResult {
  /** Flat non-indexed positions, 9 floats per output triangle. */
  readonly positions: Float32Array;
  /** Flat per-triangle face normals, parallel to `positions`. */
  readonly normals: Float32Array;
  /** Zone of each output triangle (lip cells + non-lip zones). */
  readonly triZones: ColorZone[];
  /** Source FeatureTag of each output triangle (lip pieces report LIP). Lets
   *  a later pass attribute cutout-tagged triangles to their color unit. */
  readonly triTags: Int32Array;
}

const EPS = 1e-7;

/**
 * How near a vertex must be to a cut plane to lie on it (mm). A float32 mesh
 * puts the vertices of one flat face a little to both sides of its height, and
 * a cut between them leaves slivers and colors the face as if it were above.
 */
const ON_PLANE_MM = 1e-4;

/** -1 below the plane, 1 above it, and 0 on it. */
function sideOf(value: number, plane: number): -1 | 0 | 1 {
  if (Math.abs(value - plane) <= ON_PLANE_MM) return 0;
  return value < plane ? -1 : 1;
}

/** Flat per-triangle face normals (same normal repeated for the 3 verts). */
export function faceNormals(positions: Float32Array): Float32Array {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 9) {
    const ux = positions[i + 3] - positions[i];
    const uy = positions[i + 4] - positions[i + 1];
    const uz = positions[i + 5] - positions[i + 2];
    const vx = positions[i + 6] - positions[i];
    const vy = positions[i + 7] - positions[i + 1];
    const vz = positions[i + 8] - positions[i + 2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    for (let v = 0; v < 3; v++) {
      out[i + v * 3] = nx;
      out[i + v * 3 + 1] = ny;
      out[i + v * 3 + 2] = nz;
    }
  }
  return out;
}

/** Per-triangle FeatureTag lookup from face group ranges. */
function buildTriTags(faceGroups: readonly FaceGroupData[], triangleCount: number): Int32Array {
  const tags = new Int32Array(triangleCount).fill(FeatureTag.UNKNOWN);
  for (const g of faceGroups) {
    const start = g.start / 3;
    const end = start + g.count / 3;
    for (let i = start; i < end && i < triangleCount; i++) tags[i] = g.tag;
  }
  return tags;
}

function lexLess(p: Vec3, q: Vec3): boolean {
  if (p[0] !== q[0]) return p[0] < q[0];
  if (p[1] !== q[1]) return p[1] < q[1];
  return p[2] < q[2];
}

/**
 * Clip a convex polygon to one side of an axis-aligned plane (Sutherland-Hodgman).
 * A vertex on the plane goes to both sides, and only an edge between the two
 * sides gets a new one, so both triangles on an edge cut it alike.
 */
function clipHalfspace(
  poly: readonly Vec3[],
  axis: 0 | 1 | 2,
  c: number,
  keepBelow: boolean
): Vec3[] {
  const out: Vec3[] = [];
  const dropped = keepBelow ? 1 : -1;
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const next = poly[(i + 1) % poly.length];
    const curSide = sideOf(cur[axis], c);
    if (curSide !== dropped) out.push(cur);
    if (curSide * sideOf(next[axis], c) === -1) {
      // Interpolate from the lexicographically smaller endpoint. The triangle
      // across a shared edge walks it the other way, and interpolating from
      // `cur` there gives a point a few ulps off, which float32 storage and
      // the exporter's vertex weld can then keep as two vertices (open edge).
      const [a, b] = lexLess(cur, next) ? [cur, next] : [next, cur];
      const t = (c - a[axis]) / (b[axis] - a[axis]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

/** Fan-triangulate a convex polygon into flat triangles, dropping degenerates. */
function fanTriangulate(poly: readonly Vec3[], out: number[][]): void {
  if (poly.length < 3) return;
  for (let i = 1; i + 1 < poly.length; i++) {
    const a = poly[0];
    const b = poly[i];
    const c = poly[i + 1];
    // Drop ~zero-area slivers (cross-product magnitude).
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2];
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    const cxp = uy * vz - uz * vy;
    const cyp = uz * vx - ux * vz;
    const czp = ux * vy - uy * vx;
    if (cxp * cxp + cyp * cyp + czp * czp < EPS * EPS) continue;
    out.push([a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]]);
  }
}

/** Split a set of triangles by one axis-aligned plane into below/above pieces. */
export function splitByPlane(tris: readonly number[][], axis: 0 | 1 | 2, c: number): number[][] {
  const out: number[][] = [];
  for (const t of tris) {
    const sides = [sideOf(t[axis], c), sideOf(t[axis + 3], c), sideOf(t[axis + 6], c)];
    if (!sides.includes(-1) || !sides.includes(1)) {
      out.push(t);
      continue;
    }
    const poly: Vec3[] = [
      [t[0], t[1], t[2]],
      [t[3], t[4], t[5]],
      [t[6], t[7], t[8]],
    ];
    fanTriangulate(clipHalfspace(poly, axis, c, true), out);
    fanTriangulate(clipHalfspace(poly, axis, c, false), out);
  }
  return out;
}

/** Active seam planes for the grid: corner quadrants + band heights. */
function seamPlanes(
  geom: LipGeom,
  counts: { corners: LipAxisCount; bands: LipAxisCount }
): { axis: 0 | 1 | 2; c: number }[] {
  const planes: { axis: 0 | 1 | 2; c: number }[] = [];
  // corners: 2 → front/back (y); 4 → also left/right (x).
  if (counts.corners >= 2) planes.push({ axis: 1, c: geom.cy });
  if (counts.corners === 4) planes.push({ axis: 0, c: geom.cx });
  // bands: interior horizontal planes, dividing the COLORABLE extent.
  if (counts.bands >= 2 && geom.maxZ > geom.floorZ) {
    const step = (geom.maxZ - geom.floorZ) / counts.bands;
    for (let k = 1; k < counts.bands; k++) planes.push({ axis: 2, c: geom.floorZ + k * step });
  }
  return planes;
}

/**
 * Planes every lip triangle is cut along, whatever the grid. The color floor
 * applies even to a uniform lip: without the cut, the outer face is one tall
 * quad whose centroid sits above the floor, so the whole skirt would take lip
 * color anyway — the case #3705 was filed for.
 */
function lipCutPlanes(
  geom: LipGeom,
  counts: { corners: LipAxisCount; bands: LipAxisCount },
  splitLipGrid: boolean
): { axis: 0 | 1 | 2; c: number }[] {
  const planes = splitLipGrid ? seamPlanes(geom, counts) : [];
  if (lipColorFloorActive(geom)) planes.push({ axis: 2, c: geom.floorZ });
  return planes;
}

/**
 * Build the split mesh. Every triangle is clipped along the seam planes and,
 * when an accent cut is active, at that Z plane.
 * Each sub-triangle is classified by its centroid: past an accent plane → that
 * accent (wins over every zone but text), otherwise its lip cell (lip triangles)
 * or feature-tag zone. Returns a flat position buffer + per-output triangle zones.
 */
export function splitLipMesh(input: LipSplitInput): LipSplitResult {
  const { triangleCount, faceGroups, getTriangle, geom, counts } = input;
  const labelSupportsInLabelColor = input.labelSupportsInLabelColor ?? false;
  const splitLipGrid = input.splitLipGrid ?? true;
  const cutZ = input.topAccentCutZ ?? null;
  const bottomCutZ = input.bottomAccentCutZ ?? null;
  // The clamp in `accentCutPlanes` can land the two planes on the same Z (the
  // bands tile a bin too short for both). Clipping twice there re-fans every
  // piece for nothing, so drop the duplicate — classification still separates
  // them, since `> cutZ` and `<= bottomCutZ` partition the axis.
  const bottomPlane = bottomCutZ !== null && bottomCutZ !== cutZ ? bottomCutZ : null;
  const tags = buildTriTags(faceGroups, triangleCount);
  const lipPlanes = geom ? lipCutPlanes(geom, counts, splitLipGrid) : [];

  const positions: number[] = [];
  const triZones: ColorZone[] = [];
  const triTags: number[] = [];

  for (let i = 0; i < triangleCount; i++) {
    const tag = tags[i];
    const isLip = tag === FeatureTag.LIP && geom !== null;

    // Every plane clips every triangle, lip or not. A non-lip neighbor that
    // shares a cut edge with a lip triangle must get the same new vertex, or
    // the export keeps a T-junction there and slicers report open edges. A
    // triangle wholly on one side of a plane passes through as a single piece,
    // so non-straddling geometry is not fragmented.
    let pieces: number[][] = [Array.from(getTriangle(i))];
    for (const p of lipPlanes) pieces = splitByPlane(pieces, p.axis, p.c);
    if (cutZ !== null) pieces = splitByPlane(pieces, 2, cutZ);
    if (bottomPlane !== null) pieces = splitByPlane(pieces, 2, bottomPlane);

    for (const piece of pieces) {
      const cxp = (piece[0] + piece[3] + piece[6]) / 3;
      const cyp = (piece[1] + piece[4] + piece[7]) / 3;
      const czp = (piece[2] + piece[5] + piece[8]) / 3;
      positions.push(...piece);
      triZones.push(
        classifyPiece(cxp, cyp, czp, {
          cutZ,
          bottomCutZ,
          isLip,
          geom,
          counts,
          tag,
          labelSupportsInLabelColor,
        })
      );
      triTags.push(tag);
    }
  }

  const pos = new Float32Array(positions);
  return { positions: pos, normals: faceNormals(pos), triZones, triTags: Int32Array.from(triTags) };
}

/**
 * Centroid → zone, shared by the split and in-place paths so the two can never
 * order the accents differently. Top is tested first: on a tiling pair the
 * planes coincide, and `> cutZ` / `<= bottomCutZ` then partition the axis with
 * no piece left over.
 */
function classifyPiece(
  cx: number,
  cy: number,
  cz: number,
  ctx: {
    readonly cutZ: number | null;
    readonly bottomCutZ: number | null;
    readonly isLip: boolean;
    readonly geom: LipGeom | null;
    readonly counts: { readonly corners: LipAxisCount; readonly bands: LipAxisCount };
    readonly tag: number;
    readonly labelSupportsInLabelColor: boolean;
  }
): ColorZone {
  // In the band's color a glyph disappears into the surface it sits on.
  if (ctx.tag === FeatureTag.TEXT) return 'text';
  if (ctx.cutZ !== null && sideOf(cz, ctx.cutZ) === 1) return 'topAccent';
  if (ctx.bottomCutZ !== null && sideOf(cz, ctx.bottomCutZ) !== 1) return 'bottomAccent';
  if (ctx.isLip && ctx.geom !== null) {
    // Null = under the color floor, i.e. the support skirt that blends into the
    // wall. It falls through to the tag lookup, which sends LIP to `body`.
    const cell = classifyLipCell(cx, cy, cz, ctx.geom, ctx.counts);
    if (cell !== null) return cell;
  }
  return featureTagToColorZone(ctx.tag, ctx.labelSupportsInLabelColor) ?? 'body';
}

/** True when the grid actually partitions the lip (otherwise skip splitting). */
export function lipGridIsNonTrivial(counts: {
  corners: LipAxisCount;
  bands: LipAxisCount;
}): boolean {
  return counts.corners > 1 || counts.bands > 1;
}

/**
 * Single source of truth for lip color assignment, shared by the preview
 * (`buildMultiColorGroups`) and the 3MF exporter (`materialMapping`).
 *
 * - Non-trivial grid with differing cell colors: re-tessellate the lip via
 *   {@link splitLipMesh} → returns new flat `positions` plus per-output zones.
 * - Trivial grid, no lip, or a non-trivial grid whose active cells all share
 *   one color (`lipUniform`): classify each input triangle in place →
 *   `positions` is null (caller keeps its original geometry). Splitting a
 *   uniform grid only adds avoidable CPU/memory — there are no seams to honor.
 *
 * Both callers feed the same `getTriangle`/`geom`/`counts`, so the resulting
 * `triZones` (and therefore colors) are identical across preview and export.
 */
export function computeLipColoredMesh(input: {
  readonly triangleCount: number;
  readonly faceGroups: readonly FaceGroupData[];
  readonly getTriangle: (i: number) => Tri;
  readonly geom: LipGeom | null;
  readonly counts: { readonly corners: LipAxisCount; readonly bands: LipAxisCount };
  readonly lipUniform?: boolean;
  /** Accent cut planes (see {@link LipSplitInput}). Null = that band is off. */
  readonly topAccentCutZ?: number | null;
  readonly bottomAccentCutZ?: number | null;
  readonly labelSupportsInLabelColor?: boolean;
  /**
   * Whether re-tessellation is permitted. The hit-test path passes false so the
   * returned `triZones` stays 1:1 with the input triangles (it maps a clicked
   * original-triangle index back to a zone); it accepts centroid-quantized
   * boundaries in exchange. Defaults to true.
   */
  readonly allowSplit?: boolean;
}): {
  triZones: ColorZone[];
  positions: Float32Array | null;
  normals: Float32Array | null;
  triTags: Int32Array;
} {
  const { triangleCount, faceGroups, getTriangle, geom, counts, lipUniform } = input;
  const labelSupportsInLabelColor = input.labelSupportsInLabelColor ?? false;
  const cutZ = input.topAccentCutZ ?? null;
  const bottomCutZ = input.bottomAccentCutZ ?? null;
  const allowSplit = input.allowSplit ?? true;
  const splitLipGrid = !!geom && lipGridIsNonTrivial(counts) && !lipUniform;
  const anyAccent = cutZ !== null || bottomCutZ !== null;
  const splitLipFloor = !!geom && lipColorFloorActive(geom);

  // Re-tessellate when there are exact color boundaries to honor: a non-uniform
  // lip grid, the color floor, or an accent cut (which slices every triangle at
  // its Z plane).
  if (allowSplit && (splitLipGrid || splitLipFloor || anyAccent)) {
    const r = splitLipMesh({
      triangleCount,
      faceGroups,
      getTriangle,
      geom,
      counts,
      splitLipGrid,
      topAccentCutZ: cutZ,
      bottomAccentCutZ: bottomCutZ,
      labelSupportsInLabelColor,
    });
    return { triZones: r.triZones, positions: r.positions, normals: r.normals, triTags: r.triTags };
  }

  const tags = buildTriTags(faceGroups, triangleCount);
  const triZones: ColorZone[] = new Array<ColorZone>(triangleCount);
  for (let i = 0; i < triangleCount; i++) {
    const tag = tags[i];
    const isLip = tag === FeatureTag.LIP && geom !== null;
    if (!anyAccent && !isLip) {
      triZones[i] = featureTagToColorZone(tag, labelSupportsInLabelColor) ?? 'body';
      continue;
    }
    const t = getTriangle(i);
    triZones[i] = classifyPiece(
      (t[0] + t[3] + t[6]) / 3,
      (t[1] + t[4] + t[7]) / 3,
      (t[2] + t[5] + t[8]) / 3,
      { cutZ, bottomCutZ, isLip, geom, counts, tag, labelSupportsInLabelColor }
    );
  }
  // In-place path keeps the original mesh; tags align 1:1 with input triangles.
  return { triZones, positions: null, normals: null, triTags: tags };
}
