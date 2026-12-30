// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDefaultLibrary } from '@/core/store/library';
import { layoutId } from '@/core/types';
import type { LayoutEntry } from '@/core/types';

const OWN_ID = layoutId('layoutAAAAAA');
const SHARE_ID = 'freshShare01';
const [own] = createDefaultLibrary(OWN_ID, 'Own').entries;
const reShared: LayoutEntry = {
  ...own,
  cloudShare: {
    id: SHARE_ID,
    deleteToken: 'token',
    permission: 'view',
    sharedAt: 0,
  },
};

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

it.each([
  ['the id of an own layout', OWN_ID, [own], true],
  ['the share id of an own layout', SHARE_ID, [reShared], true],
  ['the share id of another person', SHARE_ID, [own], false],
])(
  'closes the address at the start only for an own layout: %s',
  async (_name, id, entries, isClosed) => {
    window.history.replaceState(null, '', `/l/${id}/name`);
    const { closeOwnLinkAtStart, isShareClosed } =
      await import('@/features/cloud-share/utils/linkAtStart');
    closeOwnLinkAtStart(entries);
    expect(isShareClosed(id)).toBe(isClosed);
  }
);
