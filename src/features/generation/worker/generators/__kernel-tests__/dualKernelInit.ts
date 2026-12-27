/**
 * Shared dual-kernel initialization for parity / stress tests.
 *
 * Unlike `wasmInit.ts` (which selects one kernel via env var), these helpers
 * initialize BOTH OCCT and brepkit in the same process so tests can compare
 * outputs side-by-side.
 */
import { getKernel } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';

// ─── Types ──────────────────────────────────────────────────────────────────

export type GenerateBinFn = (
  params: BinParams,
  onProgress?: (stage: string, progress: number) => void,
  forExport?: boolean
) => MeshData;

/** Raw brepkit kernel interface for low-level BREP queries. */
export interface RawBrepkitKernel {
  getEntityCounts(solidId: number): number[];
  validateSolid(solidId: number): number;
  validateSolidRelaxed(solidId: number): number;
  getSolidFaces(solidId: number): Iterable<number>;
  getSolidEdges(solidId: number): Iterable<number>;
  getSurfaceType(faceId: number): string;
  getEdgeCurveType(edgeId: number): string;
  unifyFaces(solidId: number): void;
  getWireEdges(wireId: number): Iterable<number>;
}

/** Get the raw brepkit kernel, typed for direct BREP queries. */
export function getRawBrepkitKernel(): RawBrepkitKernel {
  // oxlint-disable-next-line @typescript-eslint/no-unsafe-return -- KernelInstance is typed as any in brepjs
  return getKernel('brepkit').oc;
}

/** Extract the internal solid ID from a brepkit Shape3D. */
export function getSolidId(solid: Shape3D): number {
  return (solid.wrapped as { id: number }).id;
}

// ─── Kernel initialisation ──────────────────────────────────────────────────
// Re-export from shared kernelInit.ts to keep existing imports working.

export { initBrepkitKernel, initOcctWasmKernel } from './kernelInit';

/** Import and return the generateBin function. Call after kernel init. */
export async function loadGenerateBin(): Promise<GenerateBinFn> {
  const binMod = await import('@/features/generation/worker/generators/binGenerator');
  return binMod.generateBin;
}

// ─── Mesh volume helper ─────────────────────────────────────────────────────

/**
 * Compute mesh volume via the divergence theorem.
 * Sums signed tetrahedra volumes (each triangle to origin).
 */
export function computeSignedVolume(mesh: MeshData): number {
  const { vertices, indices } = mesh;
  let vol = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    vol +=
      (vertices[i0] * (vertices[i1 + 1] * vertices[i2 + 2] - vertices[i1 + 2] * vertices[i2 + 1]) +
        vertices[i0 + 1] * (vertices[i1 + 2] * vertices[i2] - vertices[i1] * vertices[i2 + 2]) +
        vertices[i0 + 2] * (vertices[i1] * vertices[i2 + 1] - vertices[i1 + 1] * vertices[i2])) /
      6;
  }
  return Math.abs(vol);
}
