import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeLayoutLink } from '@/shared/plan/layoutLink';
import { createTestLayout, expectOk } from '@/test/testUtils';
import { importLayoutLink } from './layoutLinkImport';
import { PLAN_LINK_NEEDS_UPDATE } from './shareUrl';

const layout = createTestLayout({ name: 'Bit drawer' });
const link = expectOk(encodeLayoutLink(layout));

describe('importLayoutLink', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('imports the layout file of the link, with fresh ids', async () => {
    const first = await importLayoutLink(link);
    const second = await importLayoutLink(link);
    expect(first.errors).toEqual([]);
    expect(first.layout?.name).toBe('Bit drawer');
    expect(first.layout?.drawer).toEqual(layout.drawer);
    expect(first.layout?.layers).toHaveLength(layout.layers.length);
    expect(first.layout?.layers[0].id).not.toBe(layout.layers[0].id);
    expect(first.layout?.layers[0].id).not.toBe(second.layout?.layers[0].id);
  });

  it('gives the errors of the file import for a layout that the app does not take', async () => {
    const { drawer: _drawer, ...noDrawer } = layout;
    const bad = await importLayoutLink(expectOk(encodeLayoutLink(noDrawer)));
    expect(bad.layout).toBeNull();
    expect(bad.errors.join(' ')).toContain('drawer');
    const text = await importLayoutLink(expectOk(encodeLayoutLink(['not', 'a', 'layout'])));
    expect(text.layout).toBeNull();
    expect(text.errors.length).toBeGreaterThan(0);
  });

  it('names a damaged link, a link from a newer app and a browser that cannot inflate', async () => {
    expect(await importLayoutLink('v1.!!')).toEqual({
      layout: null,
      errors: ['The layout link is damaged.'],
    });
    expect(await importLayoutLink(link.replace(/^v1\./, 'v99.'))).toEqual({
      layout: null,
      errors: [PLAN_LINK_NEEDS_UPDATE],
    });
    vi.stubGlobal('DecompressionStream', undefined);
    expect((await importLayoutLink(link)).errors).toEqual([
      'This browser cannot open layout links. Update the browser and try again.',
    ]);
  });
});
