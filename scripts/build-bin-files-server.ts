/**
 * Bundles src/server/binFiles.ts for api/bin-files, which cannot resolve the
 * app's `@/` imports. The output is gitignored and rebuilt by `build`,
 * `typecheck` and `dev`; Vitest aliases api/_lib/binFiles to the source.
 *
 * Unlike the agent bundle, this one holds the geometry kernel: brepjs and
 * occt-wasm resolve from node_modules at runtime.
 *
 *   tsx scripts/build-bin-files-server.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { rolldown } from 'rolldown';
import type { OutputChunk, Plugin } from 'rolldown';
import { dts } from 'rolldown-plugin-dts';
import pkg from '../package.json' with { type: 'json' };

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT, 'api/_lib/binFiles/_generated');
// pnpm links node_modules/occt-wasm, and Vercel refuses a deploy whose function
// ships a file from a linked folder, so the function ships this copy instead.
const KERNEL_WASM = path.join(ROOT, 'node_modules/occt-wasm/dist/occt-wasm.wasm');
export const KERNEL_WASM_OUT = path.join(OUT_DIR, 'occt-wasm.wasm');

const EXTERNAL = new Set(
  Object.entries(pkg.dependencies as Record<string, string>)
    .filter(([, version]) => !version.startsWith('workspace:'))
    .map(([name]) => name)
);
const isExternal = (id: string): boolean =>
  id.startsWith('node:') || [...EXTERNAL].some((name) => id === name || id.startsWith(`${name}/`));

const FORBIDDEN_PACKAGES = /^(react|react-dom|zustand|three|posthog-js|idb|@react-three\/.*)(\/|$)/;
const FORBIDDEN_MODULES = [
  /\/src\/core\/store\//,
  /\/src\/i18n\//,
  /\/node_modules\/(react|react-dom|zustand|three|posthog-js|idb)\//,
];

// A Vite `?url` asset does not exist in Node: the kernel and fonts load from files.
const VITE_ASSET = /\?url$/;

export function forbiddenIn(
  chunk: Pick<OutputChunk, 'imports' | 'dynamicImports' | 'moduleIds'>
): string[] {
  return [
    ...[...chunk.imports, ...chunk.dynamicImports].filter(
      (id) => FORBIDDEN_PACKAGES.test(id) || VITE_ASSET.test(id)
    ),
    ...chunk.moduleIds.filter((id) => FORBIDDEN_MODULES.some((re) => re.test(id))),
  ];
}

// The mesh kernel serves STL imprints only, which the server refuses before it
// builds anything, and its worker loader fetches a `?url` asset.
const MANIFOLD_RUNTIME = path.join(ROOT, 'src/features/generation/worker/manifoldRuntime.ts');
const NO_MANIFOLD = `
const refused = () => new Error('The server does not load the mesh kernel.');
export function getManifoldModule() { return Promise.reject(refused()); }
export function getLoadedManifoldModule() { return null; }
export function setManifoldModuleForTests() { throw refused(); }
`;
// The baseplate page keeps export bytes in IndexedDB; a function has no IndexedDB.
const EXPORT_CACHE = path.join(ROOT, 'src/features/baseplate/utils/exportCache.ts');
const NO_EXPORT_CACHE = `
export function buildExportCacheKey() { return ''; }
export async function getCachedExports(keys) { return keys.map(() => undefined); }
export async function putCachedExports() {}
export async function getOrExport(_key, generate) { return generate(); }
`;
const STUBS = new Map([
  [MANIFOLD_RUNTIME, NO_MANIFOLD],
  [EXPORT_CACHE, NO_EXPORT_CACHE],
]);
const serverStubs: Plugin = {
  name: 'bin-files-server-stubs',
  load: (id) => STUBS.get(id) ?? null,
};

async function main(): Promise<void> {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  const bundle = await rolldown({
    input: { binFiles: path.join(ROOT, 'src/server/binFiles.ts') },
    platform: 'node',
    resolve: { alias: { '@': path.join(ROOT, 'src') } },
    external: isExternal,
    transform: { define: { __APP_VERSION__: JSON.stringify(pkg.version) } },
    plugins: [serverStubs, dts({ tsconfig: path.join(ROOT, 'tsconfig.app.json') })],
  });
  const { output } = await bundle.write({
    dir: OUT_DIR,
    format: 'es',
    entryFileNames: '[name].js',
  });
  await bundle.close();

  const problems = output
    .filter((item): item is OutputChunk => item.type === 'chunk')
    .flatMap((chunk) => forbiddenIn(chunk).map((id) => `${chunk.fileName}: ${id}`));
  if (problems.length > 0) {
    throw new Error(`The bin files bundle pulls in browser app code:\n${problems.join('\n')}`);
  }
  fs.copyFileSync(KERNEL_WASM, KERNEL_WASM_OUT);
  console.log(
    `✓ Wrote ${path.relative(ROOT, OUT_DIR)}/binFiles.js, binFiles.d.ts and occt-wasm.wasm`
  );
}

if (process.argv[1]?.endsWith('build-bin-files-server.ts')) await main();
