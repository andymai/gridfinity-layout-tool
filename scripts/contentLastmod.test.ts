import { describe, expect, it } from 'vitest';
import { findStaleTranslations, resolvePageLastmod } from './contentLastmod';

const FALLBACK = '2026-10-15';

describe('resolvePageLastmod', () => {
  it("uses the page's own date for both the sitemap and dateModified", () => {
    expect(resolvePageLastmod('2026-08-09', FALLBACK)).toEqual({
      own: '2026-08-09',
      sitemap: '2026-08-09',
      invalid: false,
    });
  });

  it('falls back silently when the page has no lastmod', () => {
    expect(resolvePageLastmod(undefined, FALLBACK)).toEqual({
      own: undefined,
      sitemap: FALLBACK,
      invalid: false,
    });
  });

  it('accepts a leap day only in a leap year', () => {
    expect(resolvePageLastmod('2024-02-29', FALLBACK).own).toBe('2024-02-29');
    expect(resolvePageLastmod('2025-02-29', FALLBACK).invalid).toBe(true);
  });

  it.each<[string, unknown]>([
    ['an impossible day that Date would roll over', '2026-02-30'],
    ['an out-of-range month', '2026-13-01'],
    ['a date without zero padding', '2026-8-9'],
    ['a full timestamp', '2026-08-09T12:00:00Z'],
    ['free text', 'August 9, 2026'],
    ['an empty string', ''],
    ['null from an empty YAML key', null],
    ['a number', 20260809],
    ['a Date object', new Date('2026-08-09T00:00:00Z')],
  ])('flags %s and falls back', (_label, value) => {
    expect(resolvePageLastmod(value, FALLBACK)).toEqual({
      own: undefined,
      sitemap: FALLBACK,
      invalid: true,
    });
  });
});

describe('findStaleTranslations', () => {
  const page = (slug: string, locale: string, lastmod: string | undefined) => ({
    slug,
    locale,
    lastmod,
  });

  it('reports a watched translation that is older than its English page', () => {
    expect(
      findStaleTranslations(
        [page('guide', 'en', '2026-10-15'), page('guide', 'nl', '2026-05-18')],
        ['nl']
      )
    ).toEqual([
      { slug: 'guide', locale: 'nl', lastmod: '2026-05-18', sourceLastmod: '2026-10-15' },
    ]);
  });

  it('accepts a translation with the same date or a newer one', () => {
    expect(
      findStaleTranslations(
        [
          page('guide', 'en', '2026-10-15'),
          page('guide', 'nl', '2026-10-15'),
          page('guide', 'de', '2026-12-31'),
        ],
        ['nl', 'de']
      )
    ).toEqual([]);
  });

  it('ignores a language that is not watched', () => {
    expect(
      findStaleTranslations(
        [page('guide', 'en', '2026-10-15'), page('guide', 'ko', '2026-05-18')],
        ['nl']
      )
    ).toEqual([]);
  });

  it('ignores a page with no English version', () => {
    expect(findStaleTranslations([page('werkstatt', 'de', '2026-05-18')], ['de'])).toEqual([]);
  });

  it.each([
    ['English page', undefined, '2026-05-18'],
    ['translation', '2026-10-15', undefined],
  ])('skips a pair when the %s has no date of its own', (_label, english, translated) => {
    expect(
      findStaleTranslations([page('guide', 'en', english), page('guide', 'nl', translated)], ['nl'])
    ).toEqual([]);
  });

  it('compares each translation with its own page, in any order', () => {
    expect(
      findStaleTranslations(
        [
          page('sizes', 'fr', '2026-08-09'),
          page('guide', 'fr', '2026-11-01'),
          page('guide', 'en', '2026-10-15'),
          page('sizes', 'en', '2026-12-22'),
        ],
        ['fr']
      ).map((stale) => stale.slug)
    ).toEqual(['sizes']);
  });
});
