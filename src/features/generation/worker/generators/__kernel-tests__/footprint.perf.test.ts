/**
 * WASM memory never shrinks, so a run that builds several bins reports the
 * high-water mark of the cases before it. To read one bin's memory, give it a
 * process of its own:
 *
 *   FOOTPRINT_CASES=32x32x6 FOOTPRINT_HOLES=magnet \
 *     pnpm exec vitest run --config vitest.profile.config.ts footprint.perf
 *
 * Results go to `footprint-bench-results.log` in the OS temp folder.
 */
// @vitest-environment node
import { appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './wasmInit';
import { buildParams } from './scenarioTypes';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { computeGenerationTimeoutMs } from '@/features/generation/bridge/generationTimeout';
import type { MeshData } from '@/features/generation/bridge/meshData';
import { PerfCollector } from '@/features/generation/worker/generators/pipeline/perfCollector';

const OUT_FILE = join(tmpdir(), 'footprint-bench-results.log');
const MB = 1024 * 1024;

type Case = readonly [width: number, depth: number, height: number];

const DEFAULT_CASES: readonly Case[] = [
  [4, 4, 6],
  [8, 8, 6],
  [16, 16, 6],
  [24, 24, 6],
  [32, 32, 6],
  [2, 100, 6],
  [3, 3, 100],
];

function casesFromEnv(): readonly Case[] {
  const raw = process.env.FOOTPRINT_CASES;
  if (!raw) return DEFAULT_CASES;
  return raw.split(',').map((c) => {
    const [w, d, h] = c.split('x').map(Number);
    return [w, d, h] as const;
  });
}

const style = process.env.FOOTPRINT_HOLES === 'magnet' ? 'magnet' : 'standard';

function emit(line: string): void {
  appendFileSync(OUT_FILE, line + '\n');
}

function meshBytes(mesh: MeshData): number {
  return (
    mesh.vertices.byteLength +
    mesh.normals.byteLength +
    mesh.indices.byteLength +
    mesh.edgeVertices.byteLength
  );
}

function benchOne([width, depth, height]: Case): void {
  const params = buildParams({
    width,
    depth,
    height,
    base: { ...DEFAULT_BIN_PARAMS.base, style, stackingLip: true },
  });
  const perf = new PerfCollector();
  const start = performance.now();
  const mesh = getGenerateBin()(params, undefined, false, undefined, perf);
  const ms = performance.now() - start;
  const stages = perf
    .snapshot(ms)
    .stages.map((s) => `${s.name}=${s.ms.toFixed(0)}`)
    .join(' ');
  emit(
    [
      `${width}x${depth}x${height} ${style}`.padEnd(22),
      `${(ms / 1000).toFixed(1)}s`.padEnd(8),
      `budget ${(computeGenerationTimeoutMs(params) / 1000).toFixed(0)}s`.padEnd(12),
      `tris ${mesh.triangleCount}`.padEnd(13),
      `mesh ${(meshBytes(mesh) / MB).toFixed(1)}MB`.padEnd(13),
      `rss ${(process.memoryUsage().rss / MB).toFixed(0)}MB`.padEnd(11),
      stages,
    ].join('')
  );
}

beforeAll(async () => {
  await initBrepjs();
  emit(`footprint bench ${new Date().toISOString()}`);
}, 60_000);

describe('bin footprint scaling', () => {
  for (const c of casesFromEnv()) {
    it(c.join('x'), () => benchOne(c));
  }
});
