import { describe, expect, it } from 'vitest';
import { budgetErrors, localeFiles, preloadedFiles, startupFiles } from './check-startup-budget';

const HTML = `<!doctype html><html><head>
<script type="application/ld+json">{"@type":"WebApplication"}</script>
<script>window.inline = true</script>
<script type="module" crossorigin src="/assets/main-abc.js"></script>
<link rel="modulepreload" crossorigin href="/assets/react-vendor-def.js">
<link rel="modulepreload" crossorigin href="/assets/startup-vendor-ghi.js">
<link rel="modulepreload" fetchpriority="low" crossorigin href="/assets/en-DXy9c20Z.js">
<link rel="stylesheet" crossorigin href="/assets/index-jkl.css">
<link rel="preload" href="/fonts/inter-var-latin.woff2" as="font">
<script defer src="/_vercel/insights/script.js"></script>
</head><body><div id="root"></div></body></html>`;

describe('startupFiles', () => {
  it('reads the module entry and every code modulepreload, and nothing else', () => {
    expect(startupFiles(HTML)).toEqual([
      'assets/main-abc.js',
      'assets/react-vendor-def.js',
      'assets/startup-vendor-ghi.js',
    ]);
  });

  it('reads attributes in any order and counts a file once', () => {
    const html =
      '<script src="/assets/main-abc.js" type="module"></script>' +
      '<link href="/assets/main-abc.js" rel="modulepreload">';
    expect(startupFiles(html)).toEqual(['assets/main-abc.js']);
  });
});

describe('preloadedFiles', () => {
  it('reads the code and the English text, because the page loads both at the start', () => {
    expect(preloadedFiles(HTML)).toEqual([...startupFiles(HTML), ...localeFiles(HTML)]);
  });
});

describe('localeFiles', () => {
  it('reads the preloaded English text, which startupFiles leaves out', () => {
    expect(localeFiles(HTML)).toEqual(['assets/en-DXy9c20Z.js']);
  });

  it('is empty when index.html does not preload the text', () => {
    const html =
      '<script type="module" src="/assets/main-abc.js"></script>' +
      '<link rel="modulepreload" href="/assets/en-route-DXy9c20Z.js">';
    expect(localeFiles(html)).toEqual([]);
    expect(startupFiles(html)).toHaveLength(2);
  });
});

describe('budgetErrors', () => {
  const budget = { gzipKb: 640, files: 8, localeGzipKb: 125 };

  it('passes a build inside every limit', () => {
    expect(
      budgetErrors({ gzipBytes: 640_000, files: 8, localeGzipBytes: 125_000 }, budget)
    ).toEqual([]);
  });

  it('names each limit that a build passes', () => {
    expect(
      budgetErrors({ gzipBytes: 680_400, files: 142, localeGzipBytes: 130_500 }, budget)
    ).toEqual([
      '142 startup JS files, over the limit of 8',
      '680.4 kB of startup JS (gzip), over the limit of 640 kB',
      '130.5 kB of English text (gzip), over the limit of 125 kB',
    ]);
  });
});
