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
});
