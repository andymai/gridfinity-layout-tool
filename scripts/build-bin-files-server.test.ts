import path from 'node:path';
import { describe, expect, it } from 'vitest';
import vercelConfig from '../vercel.json';
import { KERNEL_WASM_OUT, forbiddenIn } from './build-bin-files-server';

describe('the kernel WASM copy', () => {
  it('lands where the bin-files function ships it from', () => {
    const relative = path.relative(path.resolve(import.meta.dirname, '..'), KERNEL_WASM_OUT);
    expect(vercelConfig.functions['api/bin-files/[id].ts'].includeFiles).toContain(relative);
  });
});

describe('forbiddenIn', () => {
  it('names browser app code in the bin files bundle', () => {
    expect(
      forbiddenIn({
        imports: ['brepjs', 'occt-wasm', 'react', 'zustand', 'three', 'idb', 'node:fs'],
        dynamicImports: ['posthog-js'],
        moduleIds: [
          '/repo/src/server/binFiles.ts',
          '/repo/src/core/store/layout.ts',
          '/repo/src/i18n/index.ts',
        ],
      })
    ).toEqual([
      'react',
      'zustand',
      'three',
      'idb',
      'posthog-js',
      '/repo/src/core/store/layout.ts',
      '/repo/src/i18n/index.ts',
    ]);
  });

  it('names a Vite asset import, which Node cannot load', () => {
    expect(
      forbiddenIn({
        imports: [],
        dynamicImports: ['manifold-3d/manifold.wasm?url'],
        moduleIds: [],
      })
    ).toEqual(['manifold-3d/manifold.wasm?url']);
  });

  it('passes the kernel and pure modules', () => {
    expect(
      forbiddenIn({
        imports: ['brepjs', 'occt-wasm', 'fflate'],
        dynamicImports: [],
        moduleIds: ['/repo/src/features/generation/worker/generators/combinedExport.ts'],
      })
    ).toEqual([]);
  });
});
