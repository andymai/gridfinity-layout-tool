import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToRegexp } from 'path-to-regexp';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

interface FontFace {
  readonly family: string;
  readonly weight: string;
  readonly display: string;
  readonly file: string;
}

function descriptor(block: string, name: string): string {
  return new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(block)?.[1].replaceAll("'", '') ?? '';
}

function downloadedFonts(): FontFace[] {
  return [...html.matchAll(/@font-face\s*\{([^}]*)\}/g)]
    .map(([, block]) => ({
      family: descriptor(block, 'font-family'),
      weight: descriptor(block, 'font-weight'),
      display: descriptor(block, 'font-display'),
      file: /url\(([^)]+)\)/.exec(descriptor(block, 'src'))?.[1] ?? '',
    }))
    .filter(({ file }) => file !== '');
}

interface HeaderRule {
  readonly source: string;
  readonly headers: readonly { readonly key: string; readonly value: string }[];
}

const { headers: headerRules } = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as {
  headers: HeaderRule[];
};

function freshSeconds(path: string): number {
  const cacheControl = headerRules
    .filter(({ source }) =>
      pathToRegexp(source, [], { strict: true, sensitive: true, delimiter: '/' }).test(path)
    )
    .flatMap(({ headers }) => headers)
    .findLast(({ key }) => key.toLowerCase() === 'cache-control')?.value;
  return Number(/max-age=(\d+)/.exec(cacheControl ?? '')?.[1] ?? 0);
}

// The browser paints nothing before each stylesheet in the page has an answer,
// so a stylesheet from another server lets that server hold back the first paint.
describe('the fonts of the app page', () => {
  it('waits for no stylesheet from another server', () => {
    const external = [...html.matchAll(/<link\b[^>]*>/gi)]
      .map(([tag]) => tag)
      .filter((tag) => /rel="stylesheet"/i.test(tag) && /href="(?:https?:)?\/\//i.test(tag));
    expect(external).toEqual([]);
  });

  it('opens no connection to Google Fonts', () => {
    expect(html.match(/fonts\.(?:googleapis|gstatic)\.com/g) ?? []).toEqual([]);
  });

  // The labels on the grid use all three: 400 for the size below a name, 500
  // for a name and 600 for a size alone.
  it('has the mono font in each weight that the app draws', () => {
    const weights = downloadedFonts()
      .filter(({ family }) => family === 'IBM Plex Mono')
      .map(({ weight }) => weight);
    expect(weights).toEqual(['400', '500', '600']);
  });

  it('never swaps a font in after the text is on screen', () => {
    expect(downloadedFonts().filter(({ display }) => display !== 'optional')).toEqual([]);
  });

  // An optional font that the browser must ask about first loses to the
  // fallback on each visit without a service worker.
  it('lets the browser keep each font for a year, as Google Fonts does', () => {
    const files = downloadedFonts().map(({ file }) => file);
    expect(files.filter((file) => freshSeconds(file) < 365 * 24 * 60 * 60)).toEqual([]);
  });

  it('declares only WOFF2 files that are in public/', () => {
    for (const { file } of downloadedFonts()) {
      const signature = readFileSync(join(ROOT, 'public', file)).toString('latin1', 0, 4);
      expect(signature, file).toBe('wOF2');
    }
  });
});
