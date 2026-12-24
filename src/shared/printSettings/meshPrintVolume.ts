import { estimateFilament, sideShellMm, type PrintEstimate, type PrintVolume } from './filament';
import type { PrintSettings } from './printSettings';

export interface MeshSize {
  readonly volumeMm3: number;
  readonly areaMm2: number;
}

export interface ClosedMesh {
  readonly vertices: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
}

/** What one run of the printer makes. */
export type PrintJob = readonly { readonly mesh: ClosedMesh; readonly copies: number }[];

export function measureMesh({ vertices, indices }: ClosedMesh): MeshSize {
  let volume = 0;
  let area = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    const ux = vertices[b] - vertices[a];
    const uy = vertices[b + 1] - vertices[a + 1];
    const uz = vertices[b + 2] - vertices[a + 2];
    const vx = vertices[c] - vertices[a];
    const vy = vertices[c + 1] - vertices[a + 1];
    const vz = vertices[c + 2] - vertices[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    volume += vertices[a] * nx + vertices[a + 1] * ny + vertices[a + 2] * nz;
    area += Math.hypot(nx, ny, nz);
  }
  return { volumeMm3: Math.abs(volume) / 6, areaMm2: area / 2 };
}

/**
 * How much of a part is shell, from no more than its volume and surface. A shell
 * over all of the surface would be right for a block, and too much for a part
 * whose thin ribs share one shell between both sides: the curve levels off as the
 * shells come to fill the part.
 */
export function printVolumeOf({ volumeMm3, areaMm2 }: MeshSize, sideMm: number): PrintVolume {
  if (volumeMm3 <= 0) return { volumeMm3: 0, coreMm3: 0 };
  const shells = (areaMm2 * sideMm) / volumeMm3;
  return { volumeMm3, coreMm3: volumeMm3 * (1 - shells / (1 + shells ** 4) ** 0.25) };
}

const measured = new WeakMap<ArrayLike<number>, MeshSize>();

function sizeOf(mesh: ClosedMesh): MeshSize {
  const size = measured.get(mesh.vertices) ?? measureMesh(mesh);
  measured.set(mesh.vertices, size);
  return size;
}

export function estimatePrintJobs(
  jobs: readonly PrintJob[],
  settings: PrintSettings
): Pick<PrintEstimate, 'printTimeMinutes' | 'gramsFilament'> {
  const side = sideShellMm(settings.nozzleSizeMm);
  let printTimeMinutes = 0;
  let gramsFilament = 0;
  for (const job of jobs) {
    let volumeMm3 = 0;
    let coreMm3 = 0;
    for (const { mesh, copies } of job) {
      const part = printVolumeOf(sizeOf(mesh), side);
      volumeMm3 += part.volumeMm3 * copies;
      coreMm3 += part.coreMm3 * copies;
    }
    const print = estimateFilament({ volumeMm3, coreMm3 }, settings);
    printTimeMinutes += print.printTimeMinutes;
    gramsFilament += print.gramsFilament;
  }
  return { printTimeMinutes, gramsFilament };
}
