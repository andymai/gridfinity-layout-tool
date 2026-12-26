import { describe, expect, it } from 'vitest';
import { addLoadedFiles, precacheEntries } from './vite-precache';

interface Chunk {
  readonly imports?: readonly string[];
  readonly css?: readonly string[];
  readonly assets?: readonly string[];
}

function chunk({ imports = [], css = [], assets = [] }: Chunk) {
  return {
    type: 'chunk' as const,
    imports,
    viteMetadata: { importedCss: new Set(css), importedAssets: new Set(assets) },
  };
}

const ASSET = { type: 'asset' as const };

const BUNDLE = {
  'assets/main-1.js': chunk({
    imports: ['assets/vendor-1.js'],
    css: ['assets/index-1.css'],
    assets: ['assets/generation.worker-1.js'],
  }),
  'assets/generation.worker-1.js': ASSET,
  'assets/vendor-1.js': chunk({}),
  'assets/index-1.css': ASSET,
  'assets/en-1.js': chunk({}),
  'assets/PrintModal-1.js': chunk({
    imports: ['assets/main-1.js', 'assets/printShared-1.js'],
    css: ['assets/PrintModal-1.css'],
  }),
  'assets/PrintModal-1.css': ASSET,
  'assets/printShared-1.js': chunk({
    css: ['assets/printShared-1.css'],
    assets: ['assets/ruler-1.svg', 'assets/ruler-font-1.woff2'],
  }),
  'assets/printShared-1.css': ASSET,
  'assets/ruler-1.svg': ASSET,
  'assets/ruler-font-1.woff2': ASSET,
  'assets/SupportersPage-1.js': chunk({
    imports: ['assets/main-1.js'],
    css: ['assets/supporters-1.css'],
    assets: ['assets/press-start-2p-latin-1.woff2', 'assets/badge-1.png'],
  }),
  'assets/supporters-1.css': ASSET,
  'assets/press-start-2p-latin-1.woff2': ASSET,
  'assets/badge-1.png': ASSET,
  'assets/YearPage-1.js': chunk({
    css: ['assets/year-1.css'],
    assets: ['assets/anybody-latin-1.woff2'],
  }),
  'assets/year-1.css': ASSET,
  'assets/anybody-latin-1.woff2': ASSET,
};

const PUBLIC_FILES = ['fonts/inter-var-latin.woff2', 'icons/favicon.svg', 'index.html'];
const ROOTS = ['assets/main-1.js', 'assets/PrintModal-1.js', 'assets/en-1.js'];

function precachedUrls(roots: readonly string[]): string[] {
  const files = new Set<string>();
  for (const root of roots) addLoadedFiles(files, BUNDLE, root);
  const manifest = [...Object.keys(BUNDLE), ...PUBLIC_FILES].map((url) => ({ url }));
  return precacheEntries(manifest, files).map((entry) => entry.url);
}

describe('the precache', () => {
  it('leaves out the files that only the supporters pages load', () => {
    const urls = precachedUrls(ROOTS);
    expect(urls.filter((url) => /supporters|press-start|badge|year|anybody/i.test(url))).toEqual(
      []
    );
  });

  it('holds the English text, the main CSS, the print dialog CSS and the Inter font', () => {
    expect(precachedUrls(ROOTS)).toEqual(
      expect.arrayContaining([
        'assets/en-1.js',
        'assets/index-1.css',
        'assets/PrintModal-1.css',
        'fonts/inter-var-latin.woff2',
      ])
    );
  });

  it('holds the styles, images and fonts of a chunk that a precached chunk imports', () => {
    expect(precachedUrls(ROOTS)).toEqual(
      expect.arrayContaining([
        'assets/printShared-1.js',
        'assets/printShared-1.css',
        'assets/ruler-1.svg',
        'assets/ruler-font-1.woff2',
      ])
    );
  });

  it('leaves out a worker that a precached chunk starts', () => {
    expect(precachedUrls(ROOTS)).not.toContain('assets/generation.worker-1.js');
  });

  it('keeps each file that the bundle did not make', () => {
    expect(precachedUrls([])).toEqual(PUBLIC_FILES);
  });
});
