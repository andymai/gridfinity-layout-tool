// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeLayoutForURL } from '@/core/storage';
import { createDefaultLibrary } from '@/core/store/library';
import type { SharedPreviewData } from '@/core/store/sharedPreview';
import { layoutId } from '@/core/types';
import type { LayoutEntry } from '@/core/types';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';

const OWN_ID = layoutId('layoutAAAAAA');
const SHARE_ID = 'AbCdEf123456';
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
const SHARE_PATH = `/l/${SHARE_ID}/workbench`;
const layout = createTestLayout({ name: 'Workbench' });
const SHARE_HASH = `#share=${encodeLayoutForURL(layout)}`;

const visit = (address: string, state: unknown = null) =>
  window.history.replaceState(state, '', address);

const loadPage = () => {
  vi.resetModules();
  return import('@/features/cloud-share/utils/linkAtStart');
};

const previewOf = (cloudShareId: string | null): SharedPreviewData => ({
  layout,
  originalName: 'Workbench',
  authorName: null,
  cloudShareId,
  permission: null,
});

beforeEach(() => {
  resetAllStores();
  sessionStorage.clear();
  visit('/');
});

afterEach(() => {
  vi.restoreAllMocks();
  visit('/');
});

describe('linkAtStart', () => {
  it('keeps the link of the first read when the address changes', async () => {
    const page = await loadPage();
    visit(SHARE_PATH);
    expect(page.linkAtStart().cloudShareId).toBe(SHARE_ID);
    visit('/designer');
    expect(page.linkAtStart().cloudShareId).toBe(SHARE_ID);
  });
});

describe('returnToLink', () => {
  it.each([
    [SHARE_PATH, SHARE_ID, null],
    [`/${SHARE_HASH}`, null, SHARE_HASH],
  ])('takes the link of the address %#', async (address, cloudShareId, hash) => {
    const page = await loadPage();
    page.linkAtStart();
    visit(address);
    expect(page.returnToLink()).toBe(true);
    expect(page.linkAtStart()).toMatchObject({ cloudShareId, hash });
  });

  it('leaves the first link when the address has none', async () => {
    const page = await loadPage();
    const first = page.linkAtStart();
    expect(page.returnToLink()).toBe(false);
    expect(page.linkAtStart()).toBe(first);
  });

  it('leaves the address of a layout in the library to the routing', async () => {
    const page = await loadPage();
    const { useLibraryStore } = await import('@/core/store/library');
    const { library } = useLibraryStore.getState();
    const { createLayoutEntry } = await import('@/core/storage');
    const created = expectOk(await createLayoutEntry(layout, library, { name: 'Workbench' }));
    useLibraryStore.getState().setLibrary(created.library);
    visit(`/l/${created.layoutId}/workbench`);
    expect(page.returnToLink()).toBe(false);
  });

  it('does not open a closed link again', async () => {
    const page = await loadPage();
    page.closePreviewLink(previewOf(SHARE_ID));
    visit(SHARE_PATH);
    page.returnToLink();
    expect(page.isLinkClosed(SHARE_ID)).toBe(true);
  });
});

describe('closePreviewLink', () => {
  it('keeps a cloud share closed after a reload', async () => {
    (await loadPage()).closePreviewLink(previewOf(SHARE_ID));
    const reloaded = await loadPage();
    expect(reloaded.isLinkClosed(SHARE_ID)).toBe(true);
    expect(reloaded.isLinkClosed('Zz1234567890')).toBe(false);
  });

  it('closes the hash that the preview came from', async () => {
    const page = await loadPage();
    page.closePreviewLink(previewOf(null));
    expect(page.isLinkClosed(SHARE_HASH)).toBe(false);
    page.rememberPreviewHash(layout, SHARE_HASH);
    page.closePreviewLink(previewOf(null));
    expect(page.isLinkClosed(SHARE_HASH)).toBe(true);
  });

  it.each(['{', '{"a":1}'])(
    'starts with no closed links when the storage holds %s',
    async (bad) => {
      sessionStorage.setItem('gridfinity-closed-links', bad);
      expect((await loadPage()).isLinkClosed(SHARE_ID)).toBe(false);
    }
  );

  it('keeps a link closed in memory when the storage refuses', async () => {
    const page = await loadPage();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused');
    });
    page.closePreviewLink(previewOf(SHARE_ID));
    expect(page.isLinkClosed(SHARE_ID)).toBe(true);
  });
});

describe('readRequestedLink', () => {
  it('opens a closed link again, also after a reload', async () => {
    const page = await loadPage();
    page.closePreviewLink(previewOf(SHARE_ID));
    visit(SHARE_PATH);
    expect(page.readRequestedLink().cloudShareId).toBe(SHARE_ID);
    expect(page.isLinkClosed(SHARE_ID)).toBe(false);
    expect((await loadPage()).isLinkClosed(SHARE_ID)).toBe(false);
  });

  it('marks the history entry of a hash link as read, and keeps its state', async () => {
    const page = await loadPage();
    visit(`/${SHARE_HASH}`, { layoutId: 'own' });
    expect(page.isEntryRead()).toBe(false);
    page.readRequestedLink();
    expect(page.isEntryRead()).toBe(true);
    expect(window.history.state).toMatchObject({ layoutId: 'own' });
    expect(window.location.hash).toBe(SHARE_HASH);
  });
});

it.each([
  ['the id of an own layout', OWN_ID, [own], true],
  ['the share id of an own layout', SHARE_ID, [reShared], true],
  ['the share id of another person', SHARE_ID, [own], false],
])(
  'closes the address at the start only for an own layout: %s',
  async (_name, id, entries, isClosed) => {
    visit(`/l/${id}/name`);
    const { closeOwnLinkAtStart, isLinkClosed } = await loadPage();
    closeOwnLinkAtStart(entries);
    expect(isLinkClosed(id)).toBe(isClosed);
  }
);
