// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { ChangeSet } from '@/core/cqrs/changeSet/schema';
import { isOk } from '@/core/result';
import {
  CHANGE_LINK_MAX_CHARS,
  changeLinkUrl,
  decodeChangeLink,
  encodeChangeLink,
} from './changeLink';

const set: ChangeSet = {
  v: 1,
  layoutId: 'desk',
  baseRev: 'abcd1234abcd1234',
  summary: 'Add a bin for M3 screws',
  ops: [
    {
      op: 'addBin',
      ref: 'm3',
      layer: { id: 'layer-1' },
      x: 3,
      y: 0,
      width: 1,
      depth: 1,
      height: 3,
      label: 'M3 screws',
    },
  ],
};

const value = (encoded: ReturnType<typeof encodeChangeLink>): string => {
  if (!isOk(encoded)) throw new Error(encoded.error.kind);
  return encoded.value;
};

afterEach(() => window.history.replaceState(null, '', '/'));

describe('change links', () => {
  it('carries a change set to the app and back, unchanged', async () => {
    const decoded = await decodeChangeLink(value(encodeChangeLink(set)));
    expect(isOk(decoded) && decoded.value).toEqual(set);
    const url = changeLinkUrl('https://gridfinitylayouttool.com', set);
    expect(isOk(url) && url.value).toMatch(/^https:\/\/gridfinitylayouttool\.com\/#changes=v1\./);
  });

  it('asks for an update on a newer version, and refuses a damaged or foreign set', async () => {
    const encoded = value(encodeChangeLink(set));
    expect(await decodeChangeLink(`v2.${encoded.slice(3)}`)).toMatchObject({
      error: { kind: 'newer-version', version: 2 },
    });
    expect(await decodeChangeLink('v1.not!base64')).toMatchObject({ error: { kind: 'malformed' } });
    const wrong = value(encodeChangeLink({ ...set, summary: '' }));
    expect(await decodeChangeLink(wrong)).toMatchObject({ error: { kind: 'invalid' } });
    expect(await decodeChangeLink(`v1.${'A'.repeat(CHANGE_LINK_MAX_CHARS)}`)).toMatchObject({
      error: { kind: 'malformed' },
    });
  });

  it('refuses a set that links a bin to a design, which no link can know', async () => {
    const linked: ChangeSet = {
      ...set,
      ops: [{ op: 'updateBin', bin: { id: 'a' }, set: { design: 'design_1' } }],
    };
    expect(await decodeChangeLink(value(encodeChangeLink(linked)))).toMatchObject({
      error: { kind: 'invalid' },
    });
    const plain: ChangeSet = {
      ...set,
      ops: [{ op: 'updateBin', bin: { id: 'a' }, set: { height: 4 } }],
    };
    expect(isOk(await decodeChangeLink(value(encodeChangeLink(plain))))).toBe(true);
  });

  it('refuses a set that the app could not inflate, however small it compresses', async () => {
    // Each name is 48 characters of 3 bytes each: 100 such updates make about 290 KB of JSON.
    const items = Array.from(
      { length: 20 },
      (_, i) => `${'€'.repeat(46)}${String(i).padStart(2, '0')}`
    );
    const update = { op: 'updateBin' as const, bin: { id: 'b1' }, set: { items } };
    const big: ChangeSet = { ...set, ops: Array.from({ length: 100 }, () => update) };
    expect(encodeChangeLink(big)).toMatchObject({ error: { kind: 'too-large' } });
    const fits: ChangeSet = { ...set, ops: Array.from({ length: 50 }, () => update) };
    expect(await decodeChangeLink(value(encodeChangeLink(fits)))).toMatchObject({
      ok: true,
      value: { ops: { length: 50 } },
    });
  });
});
