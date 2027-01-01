import { describe, expect, it } from 'vitest';
import { contentAlternates, contentPath, HOME_SLUG } from './contentPaths';

describe('contentPath', () => {
  it('serves English pages at the root and translations under their locale', () => {
    expect(contentPath('guide', 'en')).toBe('/guide');
    expect(contentPath('guide', 'de')).toBe('/de/guide');
    expect(contentPath('guide', 'pt-BR')).toBe('/pt-BR/guide');
  });

  it('serves a home page at the bare locale', () => {
    expect(contentPath(HOME_SLUG, 'de')).toBe('/de');
  });

  it('refuses an English home page, because the app owns /', () => {
    expect(() => contentPath(HOME_SLUG, 'en')).toThrow(/English home page/);
  });
});

describe('contentAlternates', () => {
  it('lists each language and points x-default at the English page', () => {
    expect(contentAlternates('guide', ['en', 'de'])).toEqual([
      { hreflang: 'en', path: '/guide' },
      { hreflang: 'de', path: '/de/guide' },
      { hreflang: 'x-default', path: '/guide' },
    ]);
  });

  it('gives a page without an English version no x-default', () => {
    expect(contentAlternates(HOME_SLUG, ['de'])).toEqual([{ hreflang: 'de', path: '/de' }]);
  });
});
