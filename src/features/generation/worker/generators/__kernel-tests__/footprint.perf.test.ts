/**
 * Bin footprint scaling benchmark: preview or export time and memory as the
 * grid grows.
 *
 * Each bin is built with a stacking lip. Every case appends one line
 * to `footprint-bench-results.log` in `os.tmpdir()`; nothing is asserted,
 * because timings depend on the machine.
 *
 *   FOOTPRINT_CASES  comma-separated WxDxH list, replaces the default list
 *   FOOTPRINT_STYLE  base style: standard (default), magnet, or flat
 *   FOOTPRINT_EXPORT 1 builds for export (`forExport` true) instead of preview
 *
 * WASM memory never shrinks, so the RSS of a bin in a multi-bin run is the
 * highest memory of every bin before it, not its own. For a bin's own memory,
 * run it alone in its own process:
 *
 *   FOOTPRINT_CASES=32x32x6 FOOTPRINT_STYLE=magnet \
 *     pnpm exec vitest run --config vitest.profile.config.ts footprint.perf
 *
 * The same bin for export; each result line ends its name with the mode:
 *
 *   FOOTPRINT_EXPORT=1 FOOTPRINT_CASES=32x32x6 FOOTPRINT_STYLE=magnet \
 *     pnpm exec vitest run --config vitest.profile.config.ts footprint.perf
 */
// @vitest-environment node
import { appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './wasmInit';
import { buildParams } from './scenarioTypes';
import { PerfCollector } from '../pipeline/perfCollector';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { computeGenerationTimeoutMs } from '@/features/generation/bridge/generationTimeout';
import type { BinParams } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';

type BaseStyle = BinParams['base']['style'];

interface FootprintCase {
  readonly width: number;
  readonly depth: number;
  readonly height: number;
}

const OUT_FILE = join(tmpdir(), 'footprint-bench-results.log');
const MB = 1024 * 1024;

const DEFAULT_CASES = '4x4x6,8x8x6,16x16x6,24x24x6,32x32x6,2x100x6,3x3x100';
const STYLES: readonly BaseStyle[] = ['standard', 'magnet', 'flat'];

function parseCases(raw: string): FootprintCase[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => {
      const parts = s.split('x').map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n <= 0)) {
        throw new Error(`Invalid FOOTPRINT_CASES entry "${s}"; expected WxDxH, e.g. 32x32x6`);
      }
      const [width, depth, height] = parts;
      return { width, depth, height };
    });
}

function parseStyle(raw: string | undefined): BaseStyle {
  if (raw === undefined || raw === '') return 'standard';
  const style = STYLES.find((s) => s === raw);
  if (style === undefined) {
    throw new Error(`Invalid FOOTPRINT_STYLE "${raw}"; expected one of ${STYLES.join(', ')}`);
  }
  return style;
}

const CASES = parseCases(process.env['FOOTPRINT_CASES'] ?? DEFAULT_CASES);
const STYLE = parseStyle(process.env['FOOTPRINT_STYLE']);
const FOR_EXPORT = process.env['FOOTPRINT_EXPORT'] === '1';
const MODE = FOR_EXPORT ? 'export' : 'preview';

function meshBytes(mesh: MeshData): number {
  return (
    mesh.vertices.byteLength +
    mesh.normals.byteLength +
    mesh.indices.byteLength +
    mesh.edgeVertices.byteLength
  );
}

function benchOne(c: FootprintCase): string {
  const params = buildParams({
    width: c.width,
    depth: c.depth,
    height: c.height,
    base: { ...DEFAULT_BIN_PARAMS.base, style: STYLE, stackingLip: true },
  });
  const collector = new PerfCollector();

  const start = performance.now();
  const mesh = getGenerateBin()(params, undefined, FOR_EXPORT, undefined, collector);
  const ms = performance.now() - start;

  const stages = collector
    .snapshot(ms)
    .stages.map((s) => `${s.name}=${(s.ms / 1000).toFixed(2)}s`)
    .join(' ');

  return [
    `${c.width}x${c.depth}x${c.height} ${STYLE} ${MODE}`,
    `time=${(ms / 1000).toFixed(2)}s budget=${(computeGenerationTimeoutMs(params) / 1000).toFixed(0)}s`,
    `tris=${mesh.triangleCount} mesh=${(meshBytes(mesh) / MB).toFixed(1)}MB`,
    `rss=${(process.memoryUsage().rss / MB).toFixed(0)}MB`,
    `stages: ${stages}`,
  ].join(' | ');
}

beforeAll(async () => {
  await initBrepjs();
}, 60_000);

describe(`bin ${MODE} scaling by footprint`, () => {
  for (const c of CASES) {
    it(`${c.width}x${c.depth}x${c.height} ${STYLE}`, () => {
      const line = benchOne(c) + '\n';
      appendFileSync(OUT_FILE, line);
      process.stdout.write(line);
    });
  }
});
