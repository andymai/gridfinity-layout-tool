import { readFileSync } from 'fs';
import { join } from 'path';
import { setManifoldModuleForTests } from '../../manifoldRuntime';

/** Loads the mesh engine from disk: Node has no URL to fetch its WASM from. */
export async function initMeshEngine(): Promise<void> {
  const ManifoldModule = (await import('manifold-3d')).default;
  const wasmBinary = readFileSync(join(process.cwd(), 'node_modules/manifold-3d/manifold.wasm'));
  // The published types omit `wasmBinary`, which the runtime reads.
  const options = { wasmBinary } as unknown as { locateFile: () => string };
  const module = await ManifoldModule(options);
  module.setup();
  setManifoldModuleForTests(module);
}
