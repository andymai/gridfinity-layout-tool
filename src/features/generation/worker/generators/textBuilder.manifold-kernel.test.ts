// @vitest-environment node
/**
 * Manifold-KERNEL (draft preview) text solids.
 *
 * A tracked caption extrudes one glyph at a time, and most glyphs are a single
 * profile. The draft kernel once handed back a one-profile extrude whose solid
 * was already freed, so every tracked caption failed the draft with "Cannot
 * pass deleted object as a pointer of type Manifold" (andymai/brepjs#2823).
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadFont, isErr, withScope, mesh } from 'brepjs';
import type { DisposalScope } from 'brepjs';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import { initManifoldKernel } from './__kernel-tests__/kernelInit';
import { buildTextSolid, clearTextMetricsMemo } from './textBuilder';
import type { BuildTextSolidOptions } from './textBuilder';
import { clearTextSolidCache } from './textSolidCache';

const MESH_OPTS = { tolerance: 0.5, angularTolerance: 15 };

const baseOptions: BuildTextSolidOptions = {
  text: 'SCREWS',
  style: { ...DEFAULT_TEXT_STYLE_DEFAULTS, font: 'atkinson', mode: 'engrave', margin: 1 },
  availW: 60,
  availD: 12,
  centerX: 0,
  centerY: 0,
  topZ: 5,
  depth: 0.8,
  hostThickness: 1.2,
};

beforeAll(async () => {
  await initManifoldKernel();
  const buffer = readFileSync(
    resolve(__dirname, '../../../../shared/fonts/assets/AtkinsonHyperlegible-Regular.ttf')
  );
  const result = await loadFont(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    'atkinson'
  );
  if (isErr(result)) throw new Error(`Font load failed: ${result.error.message}`);
  clearTextMetricsMemo();
}, 60_000);

beforeEach(() => {
  clearTextSolidCache();
});

function meshVertexCount(text: string, tracking: number): number {
  return withScope((scope: DisposalScope): number => {
    const built = buildTextSolid(scope, {
      ...baseOptions,
      text,
      style: { ...baseOptions.style, tracking },
    });
    if (!built) return 0;
    return mesh(built.solid, MESH_OPTS).vertices.length;
  });
}

describe('Manifold draft: text solids', () => {
  it('builds an untracked caption', () => {
    expect(meshVertexCount('SCREWS', 0)).toBeGreaterThan(0);
  });

  it('builds a tracked caption, one glyph at a time', () => {
    expect(meshVertexCount('SCREWS', 0.08)).toBeGreaterThan(0);
  });

  it('builds a tracked caption of one glyph', () => {
    expect(meshVertexCount('S', 0.08)).toBeGreaterThan(0);
  });
});
