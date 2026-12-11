// @vitest-environment node
/**
 * The kernel load as the bin-files function does it: an asset root with only
 * the WASM copy and the fonts, and no node_modules.
 */
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import vercelConfig from '../../vercel.json';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { KERNEL_WASM_COPY, designForFiles, makeBinFile } from './binFiles';

vi.mock('@/features/generation/worker/wasmInstantiator', () => ({
  ensureDesignFonts: vi.fn(async () => undefined),
  ensureFontsLoaded: vi.fn(async () => undefined),
}));

const REPO = path.resolve(import.meta.dirname, '../..');
let root = '';
const before = process.env.BIN_FILES_ASSET_ROOT;

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'bin-files-root-'));
  mkdirSync(path.dirname(path.join(root, KERNEL_WASM_COPY)), { recursive: true });
  copyFileSync(
    path.join(REPO, 'node_modules/occt-wasm/dist/occt-wasm.wasm'),
    path.join(root, KERNEL_WASM_COPY)
  );
  cpSync(path.join(REPO, 'src/shared/fonts/assets'), path.join(root, 'src/shared/fonts/assets'), {
    recursive: true,
  });
  process.env.BIN_FILES_ASSET_ROOT = root;
});

afterAll(() => {
  if (before === undefined) delete process.env.BIN_FILES_ASSET_ROOT;
  else process.env.BIN_FILES_ASSET_ROOT = before;
  rmSync(root, { recursive: true, force: true });
});

describe('the kernel WASM copy', () => {
  it('is a file that the bin-files function ships', () => {
    expect(vercelConfig.functions['api/bin-files/[id].ts'].includeFiles).toContain(
      KERNEL_WASM_COPY
    );
  });

  it('loads the kernel when the asset root has no node_modules', async () => {
    const design = designForFiles(
      JSON.stringify({
        type: 'gridfinity-bin-design',
        version: '1.0',
        name: 'Copy',
        params: DEFAULT_BIN_PARAMS,
      })
    );
    if (!design.ok) throw new Error(design.error.reason);
    const file = await makeBinFile(design.value, 'stl');
    const triangles = new DataView(
      file.data.buffer,
      file.data.byteOffset,
      file.data.byteLength
    ).getUint32(80, true);
    expect(triangles).toBeGreaterThan(0);
  }, 120_000);
});
