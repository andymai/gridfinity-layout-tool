import { describe, expect, it } from 'vitest';
import { expectErr, expectOk } from '@/test/testUtils';
import {
  DESIGN_LINK_MAX_CHARS,
  decodeDesignLink,
  designLinkUrl,
  encodeDesignLink,
} from './designLink';

const design = { name: 'Screw tray', params: { width: 2, depth: 1, height: 3 } };

describe('design link', () => {
  it('carries a design file through a link', async () => {
    const encoded = expectOk(encodeDesignLink(design));
    expect(encoded).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(JSON.parse(expectOk(await decodeDesignLink(encoded)))).toEqual({
      type: 'gridfinity-bin-design',
      version: '1.0',
      ...design,
    });
  });

  it('gives the same link for the same design', () => {
    expect(encodeDesignLink(design)).toEqual(encodeDesignLink(structuredClone(design)));
  });

  it('opens the bin designer', () => {
    expect(expectOk(designLinkUrl('https://example.test', design))).toMatch(
      /^https:\/\/example\.test\/designer#design=v1\./
    );
  });

  it('refuses a design that is too large for a link', () => {
    const noise = Array.from({ length: 4000 }, (_, i) => (i * 2654435761) % 4294967296);
    const error = expectErr(encodeDesignLink({ name: 'Big', params: { noise } }));
    expect(error.kind).toBe('too-large');
    expect(error.chars).toBeGreaterThan(DESIGN_LINK_MAX_CHARS);
  });

  it('refuses text that deflates small but is past what a link may inflate to', () => {
    const repeated = encodeDesignLink({ name: 'Big', params: { note: 'a'.repeat(300_000) } });
    expect(expectErr(repeated).kind).toBe('too-large');
  });

  it('refuses a damaged link and a link from a newer app', async () => {
    expect(expectErr(await decodeDesignLink('nonsense'))).toEqual({ kind: 'malformed' });
    expect(expectErr(await decodeDesignLink('v1.AAAA'))).toEqual({ kind: 'malformed' });
    expect(expectErr(await decodeDesignLink(`v1.${'A'.repeat(DESIGN_LINK_MAX_CHARS)}`))).toEqual({
      kind: 'malformed',
    });
    expect(expectErr(await decodeDesignLink('v2.AAAA'))).toEqual({
      kind: 'newer-version',
      version: 2,
    });
  });
});
