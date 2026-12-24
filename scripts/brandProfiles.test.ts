import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { BRAND_PROFILE_URLS, organizationPublisher } from './brandProfiles';

const ROOT = join(import.meta.dirname, '..');

function readJsonLdBlocks(html: string): unknown[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (m) => JSON.parse(m[1] ?? '') as unknown
  );
}

function isOrganization(block: unknown): block is { '@type': string; sameAs?: unknown } {
  return (
    typeof block === 'object' &&
    block !== null &&
    (block as Record<string, unknown>)['@type'] === 'Organization'
  );
}

describe('brand profiles', () => {
  it('lists the official profiles in order', () => {
    expect(BRAND_PROFILE_URLS).toEqual([
      'https://github.com/andymai/gridfinity-layout-tool',
      'https://www.youtube.com/@gridfinitylayouttool',
      'https://www.instagram.com/gridfinitylayouttool/',
      'https://www.threads.com/@gridfinitylayouttool',
    ]);
  });

  it('matches the sameAs of the Organization block in index.html', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    const organizations = readJsonLdBlocks(html).filter(isOrganization);
    expect(organizations).toHaveLength(1);
    expect(organizations[0]?.sameAs).toEqual(BRAND_PROFILE_URLS);
  });

  it('builds the Organization publisher with the logo and profiles', () => {
    expect(organizationPublisher()).toEqual({
      '@type': 'Organization',
      name: 'Gridfinity Layout Tool',
      url: 'https://gridfinitylayouttool.com',
      logo: 'https://gridfinitylayouttool.com/icons/icon-512.png',
      sameAs: BRAND_PROFILE_URLS,
    });
  });
});
