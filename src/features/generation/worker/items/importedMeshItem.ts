/**
 * Imported-mesh bin generator module. The stored GMA1 asset IS the geometry:
 * `prepare` decodes it (async) into a small content-keyed cache, `generate`
 * re-frames the cached arrays into the bin preview convention (XY centered at
 * the origin, Z=0 at the absolute bottom — the imported mesh is stored
 * origin-normalized with bbox min at 0,0,0), and `export` re-serializes the
 * decoded mesh as binary STL. STEP is structurally impossible (no BREP solid
 * exists), mirroring the mesh-imprint rule in `binExporter.ts`.
 */
import { isErr } from '@/core/result';
import type { DecodedMeshData, MeshAssetEntry } from '@/shared/generation/meshAsset';
import { isItemKind } from '@/shared/types/item';
import type { GridfinityItem } from '@/shared/types/item';
import type { MeshData } from '../../bridge/types';
import type { ItemExportResult, ItemGeneratorModule } from './generatorRegistry';
import { buildSTLBufferFromIndexed } from '../../export/stlExporter';
import { decodeMeshEntry, meshEntryKey, meshRequestsInProgress } from '../meshFiles';
// Direct descriptor import, NOT the registry: the worker bundle never runs
// registerDescriptors() (that's a main-thread module), so a registry lookup
// here would throw at export time.
import { importedMeshDescriptor } from '@/shared/items/importedMesh/descriptor';

/** Decoded assets kept per worker, keyed by `meshEntryKey`. */
const MAX_DECODED_ASSETS = 4;

const decodedAssets = new Map<string, DecodedMeshData>();

/**
 * Keep `decoded` as the newest asset and drop the oldest ones past the limit.
 * Drops nothing while another request is in progress: it may have prepared its
 * asset and not yet built with it, and it never prepares again.
 */
function keepDecoded(key: string, decoded: DecodedMeshData): void {
  decodedAssets.delete(key);
  decodedAssets.set(key, decoded);
  if (meshRequestsInProgress() > 1) return;
  for (const oldest of decodedAssets.keys()) {
    if (decodedAssets.size <= MAX_DECODED_ASSETS) return;
    decodedAssets.delete(oldest);
  }
}

async function decodeCached(asset: MeshAssetEntry): Promise<DecodedMeshData> {
  const key = meshEntryKey(asset);
  const hit = decodedAssets.get(key);
  if (hit) {
    keepDecoded(key, hit);
    return hit;
  }
  const decoded = await decodeMeshEntry(asset);
  if (decoded === null) {
    throw new Error('Imported mesh file has not reached the worker');
  }
  if (isErr(decoded)) {
    throw new Error(`Imported mesh asset failed to decode: ${decoded.error.message}`);
  }
  keepDecoded(key, decoded.value);
  return decoded.value;
}

export function clearImportedMeshCache(): void {
  decodedAssets.clear();
}

/**
 * Re-frame the stored mesh into the preview convention: stored positions have
 * bbox min at (0,0,0); generated bins are XY-centered on the origin with Z=0
 * at the bottom. Returns a fresh array — cached arrays are never handed to
 * the postMessage path.
 */
function centerPositions(decoded: DecodedMeshData, sizeX: number, sizeY: number): Float32Array {
  const centered = new Float32Array(decoded.positions.length);
  const dx = sizeX / 2;
  const dy = sizeY / 2;
  for (let i = 0; i < decoded.positions.length; i += 3) {
    centered[i] = decoded.positions[i] - dx;
    centered[i + 1] = decoded.positions[i + 1] - dy;
    centered[i + 2] = decoded.positions[i + 2];
  }
  return centered;
}

export const importedMeshGeneratorModule: ItemGeneratorModule = {
  kind: 'importedMesh',

  prepare: async (item: GridfinityItem) => {
    if (!isItemKind(item, 'importedMesh')) return;
    await decodeCached(item.structure.asset);
  },

  generate: (item, onProgress, _isExport, _signal) => {
    if (!isItemKind(item, 'importedMesh')) {
      throw new Error('importedMesh generator received a non-importedMesh item');
    }
    const { asset } = item.structure;
    const decoded = decodedAssets.get(meshEntryKey(asset));
    if (!decoded) {
      throw new Error('Imported mesh asset not prepared — prepare() must run before generate()');
    }
    onProgress('merge', 0.9);
    const vertices = centerPositions(decoded, asset.sizeMm.x, asset.sizeMm.y);
    const meshData: MeshData = {
      vertices,
      // Empty normals/edges: useMeshGeometry computes vertex normals and
      // derives crease edges via its EdgesGeometry fallback.
      normals: new Float32Array(0),
      indices: new Uint32Array(decoded.indices),
      edgeVertices: new Float32Array(0),
      triangleCount: decoded.indices.length / 3,
    };
    return meshData;
  },

  export: async (item, format): Promise<ItemExportResult> => {
    if (!isItemKind(item, 'importedMesh')) {
      throw new Error('importedMesh export received a non-importedMesh item');
    }
    if (format === 'step') {
      throw new Error(
        'STEP export is not available for imported STL designs — the stored geometry is a mesh with no BREP solid. Use STL or 3MF.'
      );
    }
    const { asset } = item.structure;
    const decoded = await decodeCached(asset);
    const fileName = importedMeshDescriptor.exportFileName(item.envelope, item.structure);
    // Exported STL keeps the stored origin-normalized frame (bbox min at
    // 0,0,0 — bottom on the build plate), which is what slicers expect.
    const data = buildSTLBufferFromIndexed(
      decoded.positions,
      new Float32Array(0),
      decoded.indices,
      fileName
    );
    return { data, fileName: `${fileName}.stl` };
  },
};
