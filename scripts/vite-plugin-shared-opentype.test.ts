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

  it('rereads the library when its file changes between builds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'shared-opentype-source-'));
    const source = join(dir, 'opentype.module.js');
    const emit = async (code: string): Promise<{ name: string; code: string }> => {
      writeFileSync(source, code);
      const plugin = sharedOpentype({ source });
      const emitted: { name: string; code: string }[] = [];
      const call = (
        hook: 'configResolved' | 'resolveId' | 'generateBundle',
        context: unknown,
        ...args: unknown[]
      ): unknown => {
        const handler = plugin[hook];
        const fn = typeof handler === 'function' ? handler : handler?.handler;
        return (fn as ((...a: unknown[]) => unknown) | undefined)?.apply(context, args);
      };
      call('configResolved', {}, { build: { target: ['es2020'] } });
      call('resolveId', {}, 'opentype.js');
      call('generateBundle', {
        emitFile: (file: { fileName: string; source: string }) =>
          emitted.push({ name: file.fileName, code: file.source }),
      });
      const [file] = emitted;
      if (!file) throw new Error('no opentype file');
      return file;
    };

    try {
      const first = await emit('export const version = "one";');
      const second = await emit('export const version = "two";');
      expect(second.code).toContain('two');
      expect(second.name).not.toBe(first.name);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
