import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { CONTENT_SLUGS, DOCS_PREFIX } from './contentRoutes';

const ROOT = join(import.meta.dirname, '..');

const FALLBACK_PATTERN =
  /(<div id="seo-fallback"[^>]*>\s*<noscript><style>[^<]*<\/style><\/noscript>)([\s\S]*?)(<\/div>\s*<\/div>\s*<script type="module")/;

const REPO_URL = 'https://github.com/andymai/gridfinity-layout-tool';

describe('home page crawler fallback', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const match = FALLBACK_PATTERN.exec(html);
  const body = match?.[2] ?? '';

  it('keeps the open and close structure that build-route-entries swaps', () => {
    expect(match).not.toBeNull();
    expect(body).not.toMatch(/<div\b/i);
  });

  it('links only to content pages and the docs', () => {
    const hrefs = [...body.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThan(0);
    const allowed = new Set<string>([...CONTENT_SLUGS.map((slug) => `/${slug}`), DOCS_PREFIX]);
    for (const href of hrefs) {
      expect(allowed.has(href), href).toBe(true);
    }
  });

  it('links the source code and names the license', () => {
    expect(body).toContain(`href="${REPO_URL}"`);
    expect(body).toContain('AGPL-3.0');
  });

  it('opens with the repo description', () => {
    expect(body).toContain(
      'A web app to plan drawer layouts with Gridfinity, a modular storage system that you 3D print. Design bins, and export baseplates as STL, STEP, or 3MF.'
    );
  });

  it('does not name a furniture brand or model', () => {
    expect(body.toLowerCase()).not.toContain('ikea');
    expect(body.toLowerCase()).not.toContain('alex');
  });

  it('no longer describes the old pen tool', () => {
    expect(body.toLowerCase()).not.toContain('pen tool');
  });
});
