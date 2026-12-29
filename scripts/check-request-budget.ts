// Vercel bills each request, so the JS file counts of the build have a limit.
// The precache has a limit on the gzip size of its files and not on their number:
// one more file adds at most one request to an install, and the limit on the JS
// files stops a build change that makes many JS files. The service worker gets the
// files one after another, after the app starts. The precache has a lower limit
// too: an offline visit needs each file that index.html loads.

import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { preloadedFiles } from './check-startup-budget';

export interface RequestBudget {
  readonly jsFiles: number;
  readonly lazyLoadFiles: number;
  readonly precacheGzipKb: number;
}

export interface ChunkImports {
  readonly loads: readonly string[];
  readonly lazy: readonly string[];
}

export interface LazyLoad {
  readonly file: string;
  readonly files: number;
}

export interface OfflineFile {
  readonly file: string;
  readonly gzipBytes: number;
}

export interface Measured {
  readonly jsFiles: number;
  readonly lazyLoad: LazyLoad;
  readonly precache: readonly OfflineFile[];
}

const STATIC_IMPORT = /(?:from|import)\s*["'`]\.\/([^"'`]+\.js)["'`]/g;
const LAZY_IMPORT = /import\(\s*["'`]\.\/([^"'`]+\.js)["'`]\s*\)/g;
const PRECACHE_ENTRY = /\{url:"([^"]+)",revision:(?:null|"[^"]*")\}/g;
const PAGE_FILE =
  /<(?:script|link)\b[^>]*\s(?:src|href)\s*=\s*["']\/((?:assets|fonts)\/[^"']+)["']/gi;

function captures(text: string, pattern: RegExp): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(pattern)) {
    if (match[1]) found.add(match[1]);
  }
  return [...found];
}

export function chunkImports(code: string): ChunkImports {
  return { loads: captures(code, STATIC_IMPORT), lazy: captures(code, LAZY_IMPORT) };
}

export function precacheFiles(serviceWorker: string): string[] {
  return captures(serviceWorker, PRECACHE_ENTRY);
}

function pageFiles(html: string): string[] {
  return captures(html, PAGE_FILE);
}

export function filesMissingOffline(html: string, precache: readonly string[]): string[] {
  return pageFiles(html).filter((file) => !precache.includes(file));
}

function staticGraph(
  roots: readonly string[],
  chunks: ReadonlyMap<string, ChunkImports>
): Set<string> {
  const seen = new Set<string>();
  const queue = [...roots];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const chunk = chunks.get(file);
    if (!chunk || seen.has(file)) continue;
    seen.add(file);
    queue.push(...chunk.loads);
  }
  return seen;
}

export function largestLazyLoad(
  chunks: ReadonlyMap<string, ChunkImports>,
  startup: readonly string[]
): LazyLoad {
  const loaded = staticGraph(startup, chunks);
  const targets = new Set([...chunks.values()].flatMap((chunk) => chunk.lazy));
  let largest: LazyLoad = { file: '', files: 0 };
  for (const file of targets) {
    const files = [...staticGraph([file], chunks)].filter((name) => !loaded.has(name)).length;
    if (files > largest.files) largest = { file, files };
  }
  return largest;
}

function kB(bytes: number): string {
  return `${(bytes / 1000).toFixed(1)} kB`;
}

export function readBudget(packageJson: string): RequestBudget {
  let requestBudget: Record<string, unknown> | undefined;
  try {
    ({ requestBudget } = JSON.parse(packageJson) as { requestBudget?: Record<string, unknown> });
  } catch (error) {
    throw new Error('check-request-budget: package.json is not valid JSON', { cause: error });
  }
  const limit = (key: keyof RequestBudget): number => {
    const value = requestBudget?.[key];
    if (typeof value === 'number') return value;
    throw new Error(`check-request-budget: "requestBudget.${key}" in package.json is not a number`);
  };
  return {
    jsFiles: limit('jsFiles'),
    lazyLoadFiles: limit('lazyLoadFiles'),
    precacheGzipKb: limit('precacheGzipKb'),
  };
}

export function measureOfflineFiles(dist: string, files: readonly string[]): OfflineFile[] {
  return files.map((file) => ({
    file,
    gzipBytes: gzipSync(fs.readFileSync(path.join(dist, file)), { level: 9 }).length,
  }));
}

function gzipTotal(files: readonly OfflineFile[]): number {
  return files.reduce((sum, { gzipBytes }) => sum + gzipBytes, 0);
}

export function requestBudgetErrors(measured: Measured, budget: RequestBudget): string[] {
  const errors: string[] = [];
  if (measured.jsFiles > budget.jsFiles) {
    errors.push(`${measured.jsFiles} JS files in the build, over the limit of ${budget.jsFiles}`);
  }
  if (measured.lazyLoad.files > budget.lazyLoadFiles) {
    errors.push(
      `${measured.lazyLoad.file} loads ${measured.lazyLoad.files} JS files on first use, over the limit of ${budget.lazyLoadFiles}`
    );
  }
  const precacheBytes = gzipTotal(measured.precache);
  if (precacheBytes > budget.precacheGzipKb * 1000) {
    const largest = [...measured.precache]
      .sort((a, b) => b.gzipBytes - a.gzipBytes)
      .slice(0, 5)
      .map(({ file, gzipBytes }) => `${file} (${kB(gzipBytes)})`);
    errors.push(
      `${kB(precacheBytes)} in the service worker precache (gzip), over the limit of ${budget.precacheGzipKb} kB. ` +
        `The largest files are ${largest.join(', ')}. ` +
        'Check PRECACHED_LAZY_MODULES in vite.config.ts and scripts/vite-precache.ts.'
    );
  }
  return errors;
}

function main(): void {
  const dist = path.join(process.cwd(), 'dist');
  const assets = path.join(dist, 'assets');
  const chunks = new Map<string, ChunkImports>();
  for (const file of fs.readdirSync(assets)) {
    if (!file.endsWith('.js')) continue;
    chunks.set(file, chunkImports(fs.readFileSync(path.join(assets, file), 'utf8')));
  }
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const startup = preloadedFiles(html).map((file) => path.basename(file));
  const precache = precacheFiles(fs.readFileSync(path.join(dist, 'sw.js'), 'utf8'));
  const measured: Measured = {
    jsFiles: chunks.size,
    lazyLoad: largestLazyLoad(chunks, startup),
    precache: measureOfflineFiles(dist, precache),
  };
  // The app always has lazy surfaces, a precache and startup files, so a zero means
  // a parser no longer reads the build output, and the checks would pass on nothing.
  if (measured.lazyLoad.files === 0 || precache.length === 0 || pageFiles(html).length === 0) {
    throw new Error(
      'check-request-budget: found no lazy import, no precache entry or no startup file in dist'
    );
  }
  const budget = readBudget(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  const errors = requestBudgetErrors(measured, budget);
  const summary =
    `${measured.jsFiles} JS files (limit ${budget.jsFiles}), ` +
    `${measured.lazyLoad.files} for the largest lazy load, ${measured.lazyLoad.file} (limit ${budget.lazyLoadFiles}), ` +
    `${precache.length} precache files, ${kB(gzipTotal(measured.precache))} gzip (limit ${budget.precacheGzipKb} kB)`;
  if (errors.length > 0) {
    console.error(`✗ Requests: ${summary}`);
    for (const error of errors) console.error(`  - ${error}`);
    console.error(
      '  Each JS file is a billed request. Check the chunk groups in vite.config.ts when a file count is over its limit, or raise "requestBudget" in package.json when the files are worth it.'
    );
    process.exitCode = 1;
  } else {
    console.log(`✓ Requests: ${summary}`);
  }
  const missing = filesMissingOffline(html, precache);
  if (missing.length > 0) {
    console.error(`✗ Offline: the service worker precache does not hold ${missing.join(', ')}`);
    console.error(
      '  index.html loads each of these, so an offline visit after an update breaks without them. Check PRECACHED_LAZY_MODULES in vite.config.ts and scripts/vite-precache.ts.'
    );
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith('check-request-budget.ts')) main();
