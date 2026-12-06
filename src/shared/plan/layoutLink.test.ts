import { describe, expect, it } from 'vitest';
import { expectErr, expectOk } from '@/test/testUtils';
import {
  LAYOUT_HASH_PREFIX,
  LAYOUT_LINK_MAX_CHARS,
  LAYOUT_LINK_VERSION,
  decodeLayoutLink,
  encodeLayoutLink,
  layoutLinkUrl,
} from './layoutLink';
import { MAX_INFLATED_BYTES } from './planLink';

const layout = { version: '1.0', name: 'Bit drawer', bins: [{ label: 'PH2 ü', x: 0, y: 0 }] };

describe('layout link', () => {
  it('carries a layout file through a link', async () => {
    const encoded = expectOk(encodeLayoutLink(layout));
    expect(encoded).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(JSON.parse(expectOk(await decodeLayoutLink(encoded)))).toEqual(layout);
    expect(encodeLayoutLink(structuredClone(layout))).toEqual(encodeLayoutLink(layout));
  });

  it('opens the layout editor', () => {
    expect(expectOk(layoutLinkUrl('https://example.test', layout))).toBe(
      `https://example.test/${LAYOUT_HASH_PREFIX}${expectOk(encodeLayoutLink(layout))}`
    );
  });

  it('refuses a layout that is too large for a link', () => {
    let seed = 1;
    const noise = Array.from({ length: 4000 }, () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed.toString(36);
    }).join('');
    const long = expectErr(encodeLayoutLink({ ...layout, name: noise }));
    expect(long.kind).toBe('too-large');
    expect(long.chars).toBeGreaterThan(LAYOUT_LINK_MAX_CHARS);
    const flat = expectErr(encodeLayoutLink({ ...layout, name: 'a'.repeat(MAX_INFLATED_BYTES) }));
    expect(flat.chars).toBeLessThanOrEqual(LAYOUT_LINK_MAX_CHARS);
  });

  it('refuses a damaged link and a link from a newer app', async () => {
    const encoded = expectOk(encodeLayoutLink(layout));
    for (const bad of ['', 'abc', 'v1.', 'v1.!!', `v1.${'A'.repeat(40)}`, encoded.slice(0, -6)]) {
      expect(expectErr(await decodeLayoutLink(bad)).kind).toBe('malformed');
    }
    expect(expectErr(await decodeLayoutLink('v1.' + 'A'.repeat(LAYOUT_LINK_MAX_CHARS))).kind).toBe(
      'malformed'
    );
    const newer = encoded.replace(/^v1\./, `v${LAYOUT_LINK_VERSION + 1}.`);
    expect(expectErr(await decodeLayoutLink(newer))).toEqual({
      kind: 'newer-version',
      version: LAYOUT_LINK_VERSION + 1,
    });
  });
});
