import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  chunkImports,
  filesMissingOffline,
  largestLazyLoad,
  measureOfflineFiles,
  precacheFiles,
  readBudget,
  requestBudgetErrors,
  type ChunkImports,
  type OfflineFile,
} from './check-request-budget';

const BUDGET = { jsFiles: 10, lazyLoadFiles: 3, precacheGzipKb: 100 };

function graph(edges: Record<string, Partial<ChunkImports>>): Map<string, ChunkImports> {
  return new Map(
    Object.entries(edges).map(([file, imports]) => [file, { loads: [], lazy: [], ...imports }])
  );
}

describe('chunkImports', () => {
  it('separates the files a chunk loads with it from the files it loads on demand', () => {
    const code =
      'import{a as b}from"./vendor-abc.js";import"./side-def.js";' +
      'export{c}from"./shared-ghi.js";' +
      'const d=()=>load(()=>import(`./Modal-jkl.js`),deps([0,1]));' +
      'const e=()=>import("./Page-mno.js");';
    expect(chunkImports(code)).toEqual({
      loads: ['vendor-abc.js', 'side-def.js', 'shared-ghi.js'],
      lazy: ['Modal-jkl.js', 'Page-mno.js'],
    });
  });

  it('counts a file once and ignores imports from other places', () => {
    const code =
      'import{a}from"./vendor-abc.js";import{b}from"./vendor-abc.js";' +
      'import x from"https://example.com/x.js";const y=import("https://example.com/y.js");';
    expect(chunkImports(code)).toEqual({ loads: ['vendor-abc.js'], lazy: [] });
  });
});

describe('largestLazyLoad', () => {
  const chunks = graph({
    'main.js': { loads: ['vendor.js'], lazy: ['Designer.js', 'Modal.js'] },
    'vendor.js': {},
    'Designer.js': { loads: ['vendor.js', 'three.js', 'shared.js'], lazy: ['Export.js'] },
    'three.js': { loads: ['shared.js'] },
    'shared.js': {},
    'Modal.js': { loads: ['shared.js'] },
    'Export.js': { loads: ['Designer.js', 'zip.js'] },
    'zip.js': {},
  });

  it('counts the static graph behind each lazy import, without the startup files', () => {
    expect(largestLazyLoad(chunks, ['main.js'])).toEqual({ file: 'Export.js', files: 5 });
  });

  it('leaves out a file that the startup graph loads already', () => {
    expect(largestLazyLoad(chunks, ['main.js', 'Designer.js'])).toEqual({
      file: 'Export.js',
      files: 2,
    });
  });

  it('stops at an import cycle', () => {
    const cycle = graph({
      'main.js': { lazy: ['a.js'] },
      'a.js': { loads: ['b.js'] },
      'b.js': { loads: ['a.js'] },
    });
    expect(largestLazyLoad(cycle, ['main.js'])).toEqual({ file: 'a.js', files: 2 });
  });

  it('reports nothing for a build without lazy imports', () => {
    expect(largestLazyLoad(graph({ 'main.js': {} }), ['main.js'])).toEqual({ file: '', files: 0 });
  });
});

describe('precacheFiles', () => {
  it('reads each entry of the precache list', () => {
    const serviceWorker =
      'e.precacheAndRoute([{url:"icons/favicon.svg",revision:"cb12"},' +
      '{url:"assets/main-abc.js",revision:null},{url:"index.html",revision:"ff00"}],{})';
    expect(precacheFiles(serviceWorker)).toEqual([
      'icons/favicon.svg',
      'assets/main-abc.js',
      'index.html',
    ]);
  });
});

describe('filesMissingOffline', () => {
  const html =
    '<link rel="canonical" href="https://example.com/">' +
    '<link rel="alternate" href="/feed.xml">' +
    '<link rel="stylesheet" href="https://example.com/assets/font.css">' +
    '<link rel="preload" href="/fonts/inter.woff2" as="font" crossorigin>' +
    '<script type="module" crossorigin src="/assets/main-abc.js"></script>' +
    '<link rel="stylesheet" crossorigin href="/assets/index-def.css">' +
    '<link rel="modulepreload" fetchpriority="low" crossorigin href="/assets/en-ghi.js">' +
    '<a href="/assets/guide.pdf">Guide</a>';
  const LOADED = [
    'fonts/inter.woff2',
    'assets/main-abc.js',
    'assets/index-def.css',
    'assets/en-ghi.js',
  ];

  it('passes when the precache holds each file that the page loads', () => {
    expect(filesMissingOffline(html, [...LOADED, 'index.html'])).toEqual([]);
  });

  it.each(LOADED)('reports %s when the precache does not hold it', (file) => {
    const precache = LOADED.filter((name) => name !== file);
    expect(filesMissingOffline(html, precache)).toEqual([file]);
  });
});

describe('measureOfflineFiles', () => {
  it('measures each file with gzip level 9 and stops at a file that is not in the build', () => {
    const dist = mkdtempSync(join(tmpdir(), 'offline-files-'));
    try {
      // Gzip levels 1, 6 and 9 give three different sizes for this text.
      const text = Array.from({ length: 5000 }, (_, i) => i * i).join(' ');
      mkdirSync(join(dist, 'assets'));
      writeFileSync(join(dist, 'assets/main.js'), text);
      expect(measureOfflineFiles(dist, ['assets/main.js'])).toEqual([
        { file: 'assets/main.js', gzipBytes: gzipSync(text, { level: 9 }).length },
      ]);
      expect(() => measureOfflineFiles(dist, ['assets/gone.js'])).toThrow('gone.js');
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
});

describe('readBudget', () => {
  it('reads the three limits', () => {
    expect(readBudget(JSON.stringify({ requestBudget: BUDGET }))).toEqual(BUDGET);
  });

  it('names package.json when it is not valid JSON', () => {
    expect(() => readBudget('{')).toThrow('package.json is not valid JSON');
  });

  it.each(Object.keys(BUDGET))('stops when %s is missing or not a number', (key) => {
    for (const value of [undefined, null, '43']) {
      const text = JSON.stringify({ requestBudget: { ...BUDGET, [key]: value } });
      expect(() => readBudget(text)).toThrow(`"requestBudget.${key}" in package.json`);
    }
  });
});

describe('requestBudgetErrors', () => {
  const offline = (...sizes: number[]): OfflineFile[] =>
    sizes.map((gzipBytes, i) => ({ file: `assets/f${i}.js`, gzipBytes }));
  const atLimit = {
    jsFiles: 10,
    lazyLoad: { file: 'Designer.js', files: 3 },
    precache: offline(60_000, 40_000),
  };

  it('passes at the limits', () => {
    expect(requestBudgetErrors(atLimit, BUDGET)).toEqual([]);
  });

  it('names each limit that the build passes', () => {
    const over = {
      jsFiles: 11,
      lazyLoad: { file: 'Designer.js', files: 4 },
      precache: offline(60_000, 41_000),
    };
    expect(requestBudgetErrors(over, BUDGET)).toEqual([
      '11 JS files in the build, over the limit of 10',
      'Designer.js loads 4 JS files on first use, over the limit of 3',
      expect.stringContaining('101.0 kB in the service worker precache'),
    ]);
  });

  it('has no limit on the number of precache files', () => {
    const many = { ...atLimit, precache: offline(...Array<number>(1000).fill(100)) };
    expect(requestBudgetErrors(many, BUDGET)).toEqual([]);
  });

  it('fails one byte over the precache limit and names the five largest files', () => {
    const over = { ...atLimit, precache: offline(5_000, 30_000, 1, 10_000, 40_000, 15_000) };
    expect(requestBudgetErrors(over, BUDGET)).toEqual([
      '100.0 kB in the service worker precache (gzip), over the limit of 100 kB. ' +
        'The largest files are assets/f4.js (40.0 kB), assets/f1.js (30.0 kB), ' +
        'assets/f5.js (15.0 kB), assets/f3.js (10.0 kB), assets/f0.js (5.0 kB). ' +
        'Check PRECACHED_LAZY_MODULES in vite.config.ts and scripts/vite-precache.ts.',
    ]);
  });
});
