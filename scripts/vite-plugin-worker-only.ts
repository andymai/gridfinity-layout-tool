import type { Plugin } from 'vite';

const KERNEL_FILE = /\/node_modules\/(?:brepjs|occt-wasm|brepkit-wasm|manifold-3d)\//;
/** Names only the address of a file, which the page may preload. Any other query still brings its code. */
const ADDRESS_ONLY = /[?&]url(?:&|$)/;

const isKernelCode = (id: string): boolean => KERNEL_FILE.test(id) && !ADDRESS_ONLY.test(id);

/**
 * Fails a build that puts a geometry kernel library in the code of the page.
 * Only the workers may load one, and they are bundled without this plugin. One
 * import of a worker module that needs the library is enough to pull it in.
 */
export function workerOnlyPackages(): Plugin {
  return {
    name: 'worker-only-packages',
    generateBundle(_options, bundle) {
      const importers = new Set<string>();
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        for (const id of output.moduleIds) {
          if (!isKernelCode(id)) continue;
          const info = this.getModuleInfo(id);
          for (const from of [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])]) {
            if (!isKernelCode(from)) importers.add(from);
          }
        }
      }
      if (importers.size === 0) return;
      this.error(
        `The page loads a geometry kernel library through ${[...importers].join(', ')}. ` +
          'Import what the page needs from a module without it.'
      );
    },
  };
}
