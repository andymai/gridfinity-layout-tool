// Vercel bills each request, and a deploy renames most files, so the file
// counts of the build set the cost of a visit and of an update. The precache has
// a lower limit too: an offline visit needs each file that index.html loads.

import fs from 'node:fs';
import path from 'node:path';
import { preloadedFiles } from './check-startup-budget';

export interface RequestBudget {
  readonly jsFiles: number;
  readonly lazyLoadFiles: number;
  readonly precacheFiles: number;
}

export interface ChunkImports {
  readonly loads: readonly string[];
  readonly lazy: readonly string[];
}

export interface LazyLoad {
  readonly file: string;
  readonly files: number;
}

export interface Measured {
  readonly jsFiles: number;
  readonly lazyLoad: LazyLoad;
  readonly precacheFiles: number;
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
  if (measured.precacheFiles > budget.precacheFiles) {
    errors.push(
      `${measured.precacheFiles} files in the service worker precache, over the limit of ${budget.precacheFiles}`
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
    precacheFiles: precache.length,
  };
  // The app always has lazy surfaces, a precache and startup files, so a zero means
  // a parser no longer reads the build output, and the checks would pass on nothing.
  if (
    measured.lazyLoad.files === 0 ||
    measured.precacheFiles === 0 ||
    pageFiles(html).length === 0
  ) {
    throw new Error(
      'check-request-budget: found no lazy import, no precache entry or no startup file in dist'
    );
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as {
    requestBudget: RequestBudget;
  };
  const budget = pkg.requestBudget;
  const errors = requestBudgetErrors(measured, budget);
  const summary =
    `${measured.jsFiles} JS files (limit ${budget.jsFiles}), ` +
    `${measured.lazyLoad.files} for the largest lazy load, ${measured.lazyLoad.file} (limit ${budget.lazyLoadFiles}), ` +
    `${measured.precacheFiles} precache files (limit ${budget.precacheFiles})`;
  if (errors.length > 0) {
    console.error(`✗ Requests: ${summary}`);
    for (const error of errors) console.error(`  - ${error}`);
    console.error(
      '  Each file is a billed request. Check the chunk groups in vite.config.ts, or raise "requestBudget" in package.json when the files are worth it.'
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
