import { build, type Plugin } from 'vite';
import { describe, expect, it } from 'vitest';
import { workerOnlyPackages } from './vite-plugin-worker-only';

const KERNEL = '/app/node_modules/brepjs/dist/brepjs.js';

function buildPage(modules: Record<string, string>): Promise<unknown> {
  const files: Plugin = {
    name: 'files',
    enforce: 'pre',
    resolveId: (id) => (id in modules ? id : null),
    load: (id) => modules[id] ?? null,
  };
  return build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, rolldownOptions: { input: '/app/main.js' } },
    plugins: [files, workerOnlyPackages()],
  });
}

describe('workerOnlyPackages', () => {
  it.each([
    ['a static import', `import { cut } from '${KERNEL}'; console.log(cut());`],
    ['a dynamic import', `import('${KERNEL}').then(({ cut }) => console.log(cut()));`],
    ['an import with a query', `import { cut } from '${KERNEL}?v=1'; console.log(cut());`],
  ])('names the module that brings the kernel library into the page, for %s', async (_t, code) => {
    const library = 'export const cut = () => Math.random();';
    await expect(
      buildPage({
        '/app/main.js': `import '/app/socket.js';`,
        '/app/socket.js': code,
        [KERNEL]: library,
        [`${KERNEL}?v=1`]: library,
      })
    ).rejects.toThrow(/through \/app\/socket\.js\./);
  });

  it('allows the address of a kernel file', async () => {
    const address = '/app/node_modules/occt-wasm/dist/occt-wasm.wasm?url';
    await expect(
      buildPage({
        '/app/main.js': `import url from '${address}'; console.log(url);`,
        [address]: `export default '/assets/occt-wasm.wasm';`,
      })
    ).resolves.toBeDefined();
  });

  it('allows a worker module that needs no kernel library', async () => {
    await expect(
      buildPage({
        '/app/main.js': `import { cells } from '/app/plan.js'; console.log(cells);`,
        '/app/plan.js': 'export const cells = Math.random();',
      })
    ).resolves.toBeDefined();
  });
});
