// @vitest-environment node
/**
 * Manifold-KERNEL (draft preview) text solids.
 *
 * A tracked caption extrudes one glyph at a time, and a glyph such as `S` is a
 * single profile. The draft therefore needs the extrude of one profile to stay
 * usable after brepjs frees the parts that it combined.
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
  const stencil = readFileSync(
    resolve(__dirname, '../../../../shared/fonts/assets/AllertaStencil-Regular.ttf')
  );
  const stencilResult = await loadFont(
    stencil.buffer.slice(stencil.byteOffset, stencil.byteOffset + stencil.byteLength),
    'allerta-stencil'
  );
  if (isErr(stencilResult)) throw new Error(`Font load failed: ${stencilResult.error.message}`);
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

  it('builds the 8 of a through-cut Ø8, whose Ø the stencil font has no form for', () => {
    const throughCut = (text: string, tracking: number): { width: number; vertices: number } =>
      withScope((scope: DisposalScope) => {
        const built = buildTextSolid(scope, {
          ...baseOptions,
          text,
          style: {
            ...baseOptions.style,
            mode: 'through-cut',
            sizeMode: 'fixed',
            fixedSize: 6,
            tracking,
          },
        });
        if (!built) return { width: 0, vertices: 0 };
        const v = mesh(built.solid, MESH_OPTS).vertices;
        let minX = Infinity;
        let maxX = -Infinity;
        for (let i = 0; i < v.length; i += 3) {
          minX = Math.min(minX, v[i]);
          maxX = Math.max(maxX, v[i]);
        }
        return { width: maxX - minX, vertices: v.length };
      });
    for (const tracking of [0, 0.08]) {
      const withSign = throughCut('Ø8', tracking);
      const digit = throughCut('8', tracking);
      expect(withSign.vertices).toBeGreaterThan(0);
      expect(withSign.width).toBeCloseTo(digit.width, 1);
      expect(throughCut('ØØ', tracking).vertices).toBe(0);
    }
  });
});
