/**
 * Compressed mesh asset codec for imported STL imprint meshes.
 *
 * An imported tool mesh is decimated in the worker, then stored inside the
 * design as a compact string: positions quantized to a uint16 grid over the
 * mesh bounding box (≤0.01mm resolution at drawer-tool scale), deflated via
 * CompressionStream, base64-encoded. The codec is symmetric and lossless
 * apart from the quantization step.
 *
 * Binary layout before compression (little-endian):
 *   magic   u32  'GMA1'
 *   vCount  u32  vertex count
 *   tCount  u32  triangle count
 *   bbox    6×f32  minX minY minZ maxX maxY maxZ
 *   pos     vCount×3 × u16  normalized to bbox per axis
 *   idx     tCount×3 × u32
 */

import { err, ok, validationImportFailed } from '@/core/result';
import type { Result, ValidationError } from '@/core/result';
import type { BinParams, Cutout } from '@/shared/types/bin';

/** A 2D silhouette ring point in mm, in the mesh's lay-flat XY frame. */
export interface MeshOutlinePoint {
  readonly x: number;
  readonly y: number;
}

/**
 * A stored imprint mesh: decimated, lay-flat oriented, compressed. Lives in
 * `BinParams.meshAssets`, referenced from cutouts with `shape: 'mesh'`.
 */
export interface MeshAsset {
  /** Original file name (sanitized, extension stripped by the importer). */
  readonly name: string;
  /** base64(deflate(quantized mesh)) — see codec layout above. */
  readonly data: string;
  readonly triangleCount: number;
  /** Oriented (lay-flat) bounding box size in mm. */
  readonly sizeMm: { readonly x: number; readonly y: number; readonly z: number };
  /**
   * Top-down silhouette outer rings (holes dropped), simplified. Powers the 2D
   * footprint render, clearance offset, and chamfer rim without decoding the
   * mesh on the main thread. Mutable array types (like `BinParams.cutouts`)
   * so the asset nests cleanly inside immer drafts of `BinParams`.
   */
  readonly outlines: MeshOutlinePoint[][];
}

/**
 * A stored design's handle on a mesh asset whose geometry and outlines live in
 * a mesh file (`meshFile.ts`), named by the SHA-256 of the file's bytes. The
 * fields a panel shows stay here, so reading them needs no file.
 */
export interface MeshAssetRef {
  readonly name: string;
  readonly hash: string;
  readonly triangleCount: number;
  readonly sizeMm: { readonly x: number; readonly y: number; readonly z: number };
  /** The mesh file's size. */
  readonly bytes: number;
}

/** What `BinParams.meshAssets` and an imported-mesh structure hold. */
export type MeshAssetEntry = MeshAsset | MeshAssetRef;

export function isMeshAssetRef(entry: MeshAssetEntry): entry is MeshAssetRef {
  return 'hash' in entry;
}

/**
 * Cache key for an entry's geometry: the file hash, or an inline asset's data,
 * with the declared triangle count. A decode is held to that count, so the same
 * bytes declared differently must not share a cached result.
 */
export function meshEntryKey(entry: MeshAssetEntry): string {
  return `${entry.triangleCount}:${isMeshAssetRef(entry) ? entry.hash : entry.data}`;
}

/** Why a mesh import failed — drives the user-facing toast + analytics reason. */
export type MeshImportErrorReason = 'too_large' | 'parse_failed' | 'not_manifold' | 'empty';

/** Rotation in degrees applied about each axis AFTER auto lay-flat. */
export interface MeshImportRotation {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Hard cap on the uploaded STL file size (bytes). */
export const MAX_MESH_FILE_BYTES = 50 * 1024 * 1024;
/** Triangle budget an imported mesh is decimated to fit. */
export const MAX_MESH_ASSET_TRIANGLES = 50_000;
/**
 * Declared triangles across one design's mesh assets, eight meshes at
 * `MAX_MESH_ASSET_TRIANGLES`. Each decode holds its asset to the declared
 * count, which makes the sum binding.
 *
 * MIRROR: `CONSTRAINTS.MAX_MESH_TRIANGLES_TOTAL` in
 * `api/_lib/designerValidationConstants.ts`.
 */
export const MAX_MESH_TRIANGLES_PER_DESIGN = 400_000;
/** Max total silhouette points across all outlines of one asset. */
export const MAX_MESH_OUTLINE_POINTS = 4000;

/**
 * Max base64 length of one asset's `data`.
 *
 * MIRROR: `CONSTRAINTS.MAX_MESH_DATA_LENGTH` in
 * `api/_lib/designerValidationConstants.ts`. The server has always enforced this
 * on the share/publish paths; the local-import path stored `meshAssets`
 * verbatim, so a hand-crafted file was the one route by which an asset far
 * outside the codec's own budget could reach the decoder.
 */
export const MAX_MESH_ASSET_DATA_LENGTH = 900_000;

/**
 * A design's mesh-imprint cutouts that will actually be cut — visible, and
 * pointing at an asset that resolves.
 *
 * Their presence decides real behaviour on both sides of the worker boundary:
 * the pocket is subtracted from the TESSELLATED mesh, after the BREP solid
 * exists, so a design carrying one has no solid that describes what the user
 * sees and `binExporter` refuses STEP for it. That refusal is a thrown error at
 * download time, so the export UI has to disable STEP on exactly the same
 * condition — hence one predicate here rather than a worker-side copy the UI
 * approximates.
 */
export function visibleMeshImprintCutouts(
  params: Pick<BinParams, 'cutouts' | 'meshAssets'>
): readonly Cutout[] {
  return params.cutouts.filter(
    (c) =>
      c.shape === 'mesh' &&
      c.hidden !== true &&
      c.meshId !== undefined &&
      params.meshAssets?.[c.meshId] !== undefined
  );
}

/** True when the design has at least one visible, resolvable mesh imprint. */
export function hasMeshImprints(params: Pick<BinParams, 'cutouts' | 'meshAssets'>): boolean {
  return visibleMeshImprintCutouts(params).length > 0;
}

/** Declared triangles across a design's mesh assets, inline or ref. */
export function meshTrianglesTotal(
  assets: Readonly<Record<string, MeshAssetEntry>> | undefined
): number {
  return Object.values(assets ?? {}).reduce((sum, asset) => sum + asset.triangleCount, 0);
}

/**
 * Whether a design's `meshAssets` carry more than the codec's budget allows.
 *
 * Deliberately checks the ENCODED length and the DECLARED triangle counts:
 * they are the only bounds available without decompressing, which is the work
 * we are trying not to do on hostile input. Each decode holds its asset to the
 * declared count.
 */
export function hasOversizedMeshAsset(params: unknown): boolean {
  if (typeof params !== 'object' || params === null) return false;
  const assets = (params as { meshAssets?: unknown }).meshAssets;
  if (typeof assets !== 'object' || assets === null) return false;

  let triangles = 0;
  for (const asset of Object.values(assets as Record<string, unknown>)) {
    if (typeof asset !== 'object' || asset === null) continue;
    const { data, triangleCount } = asset as { data?: unknown; triangleCount?: unknown };
    if (typeof data === 'string' && data.length > MAX_MESH_ASSET_DATA_LENGTH) return true;
    // A count the decoder refuses adds no work, and must not offset one it takes.
    if (
      typeof triangleCount === 'number' &&
      Number.isInteger(triangleCount) &&
      triangleCount >= 1 &&
      triangleCount <= MAX_MESH_ASSET_TRIANGLES
    ) {
      triangles += triangleCount;
    }
  }
  return triangles > MAX_MESH_TRIANGLES_PER_DESIGN;
}

const MAGIC = 0x314d4741; // 'GMA1'
const HEADER_BYTES = 4 + 4 + 4 + 6 * 4;
const QUANT_MAX = 65535;

/** Decoded mesh arrays: indexed triangles, positions in mm. */
export interface DecodedMeshData {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

async function pipeThrough(
  input: Uint8Array,
  stream: CompressionStream | DecompressionStream
): Promise<Uint8Array> {
  const src = new Blob([input as BlobPart]).stream().pipeThrough(stream);
  const buffer = await new Response(src).arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Largest decoded payload a legitimately-encoded asset can produce.
 *
 * Derived from the codec layout at the triangle budget: an indexed mesh has at
 * most 3 vertices per triangle, so `HEADER + 3·tCount·(3·u16) + tCount·(3·u32)`
 * with `tCount = MAX_MESH_ASSET_TRIANGLES`. Rounded up for headroom.
 */
export const MAX_DECODED_MESH_BYTES = HEADER_BYTES + MAX_MESH_ASSET_TRIANGLES * (3 * 6 + 12) * 2;

/**
 * Inflate `input`, aborting the moment output exceeds `limit`.
 *
 * The size checks in `decodeMeshData` all run on the FULLY decompressed buffer,
 * so on their own they cannot stop a deflate bomb: peak memory is already the
 * whole decompressed size by the time the first check executes. A tiny asset
 * that inflates to tens of gigabytes OOMs the tab or the generation worker
 * before any of them is reached.
 *
 * Reading the stream reader-by-chunk instead of `Response.arrayBuffer()` is
 * what makes the ceiling real: the accumulated length is checked between
 * chunks and the stream is cancelled on the first one that crosses it, so
 * peak memory is bounded by `limit` rather than by the attacker's ratio.
 */
async function inflateBounded(input: Uint8Array, limit: number): Promise<Uint8Array> {
  const stream = new Blob([input as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error('mesh asset exceeds the decompressed size limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBytes(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Encodes indexed mesh arrays (positions in mm) into the compressed asset
 * string. Rejects empty or non-finite geometry.
 */
export async function encodeMeshData(
  positions: Float32Array,
  indices: Uint32Array
): Promise<Result<string, ValidationError>> {
  const vertexCount = positions.length / 3;
  const triangleCount = indices.length / 3;
  if (
    vertexCount === 0 ||
    triangleCount === 0 ||
    !Number.isInteger(vertexCount) ||
    !Number.isInteger(triangleCount)
  ) {
    return err(validationImportFailed(['Mesh encode failed: empty or malformed arrays']));
  }
  // The decoder bounds inflation by the declared triangles, assuming at most 3
  // vertices each; more would encode data that cannot decode.
  if (vertexCount > triangleCount * 3) {
    return err(validationImportFailed(['Mesh encode failed: more vertices than triangles use']));
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const v = positions[i];
    if (!Number.isFinite(v)) {
      return err(validationImportFailed(['Mesh encode failed: non-finite vertex position']));
    }
    const axis = i % 3;
    if (v < min[axis]) min[axis] = v;
    if (v > max[axis]) max[axis] = v;
  }

  const raw = new ArrayBuffer(HEADER_BYTES + vertexCount * 3 * 2 + triangleCount * 3 * 4);
  const view = new DataView(raw);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, vertexCount, true);
  view.setUint32(8, triangleCount, true);
  for (let axis = 0; axis < 3; axis++) {
    view.setFloat32(12 + axis * 4, min[axis], true);
    view.setFloat32(24 + axis * 4, max[axis], true);
  }

  const extent = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const quantized = new Uint16Array(raw, HEADER_BYTES, vertexCount * 3);
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    quantized[i] =
      extent[axis] > 0 ? Math.round(((positions[i] - min[axis]) / extent[axis]) * QUANT_MAX) : 0;
  }

  const idxOffset = HEADER_BYTES + vertexCount * 3 * 2;
  const idxView = new DataView(raw, idxOffset);
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] >= vertexCount) {
      return err(validationImportFailed(['Mesh encode failed: index out of range']));
    }
    idxView.setUint32(i * 4, indices[i], true);
  }

  const compressed = await pipeThrough(new Uint8Array(raw), new CompressionStream('deflate'));
  return ok(bytesToBase64(compressed));
}

/**
 * Decodes an asset string back to indexed mesh arrays (positions in mm).
 * Validates structure so a corrupted or foreign string never yields NaN
 * geometry downstream.
 */
export async function decodeMeshData(
  data: string,
  declaredTriangles: number
): Promise<Result<DecodedMeshData, ValidationError>> {
  let compressed: Uint8Array;
  try {
    compressed = base64ToBytes(data);
  } catch {
    return err(validationImportFailed(['Mesh decode failed: corrupt asset data']));
  }
  return decodeMeshBytes(compressed, declaredTriangles);
}

/**
 * Held to `declaredTriangles`, the count the design carries for this mesh:
 * inflation stops at what that many triangles can occupy, and geometry with
 * more triangles fails, so a design's declared sum bounds the work it asks of
 * whoever opens it. Deflate would otherwise pack a far bigger mesh into the
 * same few bytes.
 */
export async function decodeMeshBytes(
  compressed: Uint8Array,
  declaredTriangles: number
): Promise<Result<DecodedMeshData, ValidationError>> {
  if (
    !Number.isInteger(declaredTriangles) ||
    declaredTriangles < 1 ||
    declaredTriangles > MAX_MESH_ASSET_TRIANGLES
  ) {
    return err(validationImportFailed(['Mesh decode failed: bad declared triangle count']));
  }
  let raw: Uint8Array;
  try {
    // At most 3 vertices of 3 u16 coordinates and 3 u32 indices per triangle.
    raw = await inflateBounded(compressed, HEADER_BYTES + declaredTriangles * (3 * 6 + 12));
  } catch {
    return err(validationImportFailed(['Mesh decode failed: corrupt asset data']));
  }

  if (raw.byteLength < HEADER_BYTES) {
    return err(validationImportFailed(['Mesh decode failed: truncated header']));
  }
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (view.getUint32(0, true) !== MAGIC) {
    return err(validationImportFailed(['Mesh decode failed: bad magic']));
  }
  const vertexCount = view.getUint32(4, true);
  const triangleCount = view.getUint32(8, true);
  const expected = HEADER_BYTES + vertexCount * 3 * 2 + triangleCount * 3 * 4;
  if (raw.byteLength !== expected || vertexCount === 0 || triangleCount === 0) {
    return err(validationImportFailed(['Mesh decode failed: size mismatch']));
  }
  if (triangleCount > declaredTriangles) {
    return err(validationImportFailed(['Mesh decode failed: more triangles than declared']));
  }

  const min = [view.getFloat32(12, true), view.getFloat32(16, true), view.getFloat32(20, true)];
  const max = [view.getFloat32(24, true), view.getFloat32(28, true), view.getFloat32(32, true)];
  if (![...min, ...max].every(Number.isFinite)) {
    return err(validationImportFailed(['Mesh decode failed: non-finite bounds']));
  }

  const positions = new Float32Array(vertexCount * 3);
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    const q = view.getUint16(HEADER_BYTES + i * 2, true);
    positions[i] = min[axis] + (q / QUANT_MAX) * (max[axis] - min[axis]);
  }

  const indices = new Uint32Array(triangleCount * 3);
  const idxOffset = HEADER_BYTES + vertexCount * 3 * 2;
  for (let i = 0; i < indices.length; i++) {
    const idx = view.getUint32(idxOffset + i * 4, true);
    if (idx >= vertexCount) {
      return err(validationImportFailed(['Mesh decode failed: index out of range']));
    }
    indices[i] = idx;
  }

  return ok({ positions, indices });
}
