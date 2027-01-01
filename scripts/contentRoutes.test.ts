import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CONTENT_HOME_LOCALES,
  CONTENT_HOME_NAVIGATION,
  DOCS_NAVIGATION,
  LLMS_NAVIGATION,
  ROOT_LLMS_FILES,
} from './contentRoutes';

describe('CONTENT_HOME_NAVIGATION', () => {
  const origin = 'https://gridfinitylayouttool.com';

  it('matches each home page as a path and as a full URL', () => {
    for (const locale of CONTENT_HOME_LOCALES)
      for (const suffix of ['', '/', '/index.html', '?utm_source=x', '#top'])
        for (const url of [`/${locale}${suffix}`, `${origin}/${locale}${suffix}`])
          expect(CONTENT_HOME_NAVIGATION.test(url), url).toBe(true);
  });

  it('leaves the app and the other pages alone', () => {
    for (const path of ['/', '/designer', '/des', '/nl', '/de/guide', '/docs/de', '/?next=/de'])
      for (const url of [path, `${origin}${path}`])
        expect(CONTENT_HOME_NAVIGATION.test(url), url).toBe(false);
  });

  it('lists exactly the locales that have a home page', () => {
    const contentDir = join(import.meta.dirname, '..', 'content');
    const withHome = readdirSync(contentDir).filter((name) =>
      existsSync(join(contentDir, name, 'home.md'))
    );
    expect([...CONTENT_HOME_LOCALES]).toEqual(withHome);
  });
});

describe('DOCS_NAVIGATION', () => {
  it('matches every docs navigation, with a query or a hash', () => {
    for (const url of [
      '/docs',
      '/docs/',
      '/docs/introduction/gridfinity-basics',
      '/docs?utm_source=help',
      '/docs#top',
    ])
      expect(DOCS_NAVIGATION.test(url), url).toBe(true);
  });

  it('leaves other app routes alone', () => {
    for (const url of ['/', '/designer', '/docsx', '/documents', '/s/docs'])
      expect(DOCS_NAVIGATION.test(url), url).toBe(false);
  });
});

describe('LLMS_NAVIGATION', () => {
  it('matches each root llms file, with a query or a hash', () => {
    for (const file of ROOT_LLMS_FILES)
      for (const url of [`/${file}`, `/${file}?x=1`, `/${file}#top`])
        expect(LLMS_NAVIGATION.test(url), url).toBe(true);
  });

  it('leaves other paths alone', () => {
    for (const url of ['/', '/llms', '/llms.txtx', '/llms-other.txt', '/docs/llms.txt'])
      expect(LLMS_NAVIGATION.test(url), url).toBe(false);
  });
});
