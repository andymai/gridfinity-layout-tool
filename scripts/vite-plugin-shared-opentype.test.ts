import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, type Plugin, type Rolldown } from 'vite';
import { describe, expect, it } from 'vitest';
import { sharedOpentype } from './vite-plugin-shared-opentype';

const MODULES: Record<string, string> = {
  '/app/main.js': [
    `import GeometryWorker from '/app/worker.js?worker';`,
    `new GeometryWorker();`,
    `import('opentype.js').then(({ parse }) => console.log(parse));`,
  ].join('\n'),
  '/app/worker.js': `import opentype from 'opentype.js'; self.onmessage = (e) => opentype.parse(e.data);`,
};

function files(): Plugin {
  return {
    name: 'files',
    enforce: 'pre',
    resolveId: (id) => ((id.split('?')[0] ?? '') in MODULES ? id : null),
    load: (id) => MODULES[id] ?? null,
  };
}

async function buildApp(): Promise<Rolldown.OutputBundle[string][]> {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    root: resolve('.'),
    build: {
      write: false,
      target: ['es2020', 'firefox78'],
      rolldownOptions: { input: '/app/main.js' },
    },
    worker: { format: 'es', plugins: () => [files(), sharedOpentype()] },
    plugins: [files(), sharedOpentype()],
  });
  const outputs = Array.isArray(result) ? result : [result];
  return outputs.flatMap((output) => ('output' in output ? output.output : []));
}

const text = (file: Rolldown.OutputBundle[string]): string =>
  file.type === 'chunk' ? file.code : String(file.source);

describe('sharedOpentype', () => {
  it('gives the page and the worker one copy of opentype.js', async () => {
    const outputs = await buildApp();
    const library = outputs.filter((file) => text(file).includes('Unsupported OpenType signature'));
    expect(library.map((file) => file.fileName)).toEqual([
      expect.stringMatching(/^assets\/opentype-[\w-]+\.js$/),
    ]);
    const [shared] = library;
    if (!shared) throw new Error('no opentype file');
    expect(text(shared)).toContain('/*! https://mths.be/codepointat');

    const name = shared.fileName.replace('assets/', './');
    const page = outputs.find((file) => file.fileName.startsWith('assets/main-'));
    const worker = outputs.find((file) => file.fileName.startsWith('assets/worker-'));
    expect(page && text(page)).toContain(name);
    expect(worker && text(worker)).toContain(name);
  }, 60_000);

  it('writes no syntax newer than the build target', async () => {
    const outputs = await buildApp();
    const shared = outputs.find((file) => /^assets\/opentype-/.test(file.fileName));
    if (!shared) throw new Error('no opentype file');
    expect(text(shared)).not.toMatch(/\|\|=|&&=|\?\?=/);
  }, 60_000);

  it('writes a file with parse as a named export and on the default export', async () => {
    const outputs = await buildApp();
    const shared = outputs.find((file) => /^assets\/opentype-/.test(file.fileName));
    if (!shared) throw new Error('no opentype file');
    const dir = mkdtempSync(join(tmpdir(), 'shared-opentype-'));
    const path = join(dir, shared.fileName.replace('assets/', ''));
    writeFileSync(path, text(shared));

    try {
      const library = (await import(/* @vite-ignore */ pathToFileURL(path).href)) as {
        parse: unknown;
        default: { parse: unknown };
      };
      expect(typeof library.parse).toBe('function');
      expect(library.default.parse).toBe(library.parse);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
