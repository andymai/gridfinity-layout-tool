import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeLayoutLink } from '@/shared/plan/layoutLink';
import { createTestBin, createTestLayout, expectOk } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { ok } from '@/core/result';
import { designId } from '@/core/types';
import {
  listNoDesignSummaries,
  portWithLateCheck,
  prepareBinParamsAsIs,
} from '@/test/mocks/designStorePort';
import { registerDesignStorePort, resetDesignStorePort } from './designStorePort';
import type { DesignStorePort } from './designStorePort';
import { importLayoutLink } from './layoutLinkImport';

const layout = createTestLayout({ name: 'Bit drawer' });
const link = expectOk(encodeLayoutLink(layout));

const saveDesign = vi.fn();
const port: DesignStorePort = {
  loadDesign: vi.fn(),
  saveDesign,
  prepareBinParams: prepareBinParamsAsIs,
  listDesignSummaries: listNoDesignSummaries,
};

describe('importLayoutLink', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetDesignStorePort();
    saveDesign.mockReset();
  });

  it('saves the designs of the file and points their bins at the saved copies', async () => {
    registerDesignStorePort(port);
    saveDesign.mockImplementation(async (design: { id: string; name: string }) => ({
      ok: true,
      value: { ...design, params: DEFAULT_BIN_PARAMS, updatedAt: '2024-01-01T00:00:00.000Z' },
    }));
    const withDesign = {
      ...layout,
      bins: [createTestBin({ layerId: layout.layers[0].id, linkedDesignId: designId('pens') })],
      linkedDesigns: [
        { id: 'pens', name: 'Pen tray', params: DEFAULT_BIN_PARAMS },
        { id: 7, name: 'No id' },
        { id: 'rack', name: 'Rack', kind: 'assembly', envelope: {}, structure: {} },
      ],
    };
    const encoded = expectOk(encodeLayoutLink(withDesign));
    const first = await importLayoutLink(encoded);
    const second = await importLayoutLink(encoded);
    expect(saveDesign).toHaveBeenCalledTimes(2);
    const savedId = (saveDesign.mock.calls[0][0] as { id: string }).id;
    expect(savedId).toMatch(/^design_link_[0-9a-f]{40}$/);
    expect(first.layout?.bins[0].linkedDesignId).toBe(savedId);
    expect(second.layout?.bins[0].linkedDesignId).toBe(savedId);
    expect(first.leftOut).toEqual(['No id', 'Rack']);
  });

  it('opens the layout when the designs cannot be saved', async () => {
    registerDesignStorePort(port);
    saveDesign.mockRejectedValue(new Error('no storage'));
    const encoded = expectOk(
      encodeLayoutLink({ ...layout, linkedDesigns: [{ id: 'pens', name: 'Pen tray', params: {} }] })
    );
    const imported = await importLayoutLink(encoded);
    expect(imported.layout?.name).toBe('Bit drawer');
    expect(imported.leftOut).toEqual(['Pen tray']);
  });

  it('stores nothing when the designs cannot be checked, and opens on the next try', async () => {
    const late = portWithLateCheck();
    registerDesignStorePort(late);
    const linkedDesigns = [{ id: 'pens', name: 'Pen tray', params: DEFAULT_BIN_PARAMS }];
    const encoded = expectOk(encodeLayoutLink({ ...layout, linkedDesigns }));
    expect(await importLayoutLink(encoded)).toMatchObject({ layout: null, problem: 'not-loaded' });
    expect(late.saveDesign).not.toHaveBeenCalled();
    expect((await importLayoutLink(encoded)).layout?.name).toBe('Bit drawer');
    expect(late.saveDesign).toHaveBeenCalledTimes(1);
  });

  it('stores no design of a link that another link replaced while it was read', async () => {
    registerDesignStorePort(port);
    const linkedDesigns = [{ id: 'pens', name: 'Pen tray', params: DEFAULT_BIN_PARAMS }];
    const encoded = expectOk(encodeLayoutLink({ ...layout, linkedDesigns }));
    await importLayoutLink(encoded, () => false);
    expect(saveDesign).not.toHaveBeenCalled();
  });

  it.each([
    ['one design of a link that is replaced while it is stored', true, ['One']],
    ['all designs of a link that nobody replaced', false, ['One', 'Two', 'Three']],
  ])('stores %s', async (_name, isReplaced, stored) => {
    registerDesignStorePort(port);
    let isWanted = true;
    saveDesign.mockImplementation(async (design: { id: string; name: string }) => {
      if (isReplaced) isWanted = false;
      return ok({ ...design, updatedAt: '2024-01-01T00:00:00.000Z' });
    });
    const linkedDesigns = ['One', 'Two', 'Three'].map((name) => ({
      id: name,
      name,
      params: DEFAULT_BIN_PARAMS,
    }));
    const encoded = expectOk(encodeLayoutLink({ ...layout, linkedDesigns }));
    const imported = await importLayoutLink(encoded, () => isWanted);
    expect(saveDesign.mock.calls.map(([design]) => (design as { name: string }).name)).toEqual(
      stored
    );
    expect(imported.layout?.name).toBe(isReplaced ? undefined : 'Bit drawer');
  });

  it('stores no design of a link that is replaced while its first design is checked', async () => {
    let isWanted = true;
    registerDesignStorePort({
      ...port,
      prepareBinParams: async (params) => {
        isWanted = false;
        return prepareBinParamsAsIs(params);
      },
    });
    const linkedDesigns = [{ id: 'pens', name: 'Pen tray', params: DEFAULT_BIN_PARAMS }];
    const encoded = expectOk(encodeLayoutLink({ ...layout, linkedDesigns }));
    await importLayoutLink(encoded, () => isWanted);
    expect(saveDesign).not.toHaveBeenCalled();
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
      errors: [],
      problem: 'malformed',
    });
    expect(await importLayoutLink(link.replace(/^v1\./, 'v99.'))).toEqual({
      layout: null,
      errors: [],
      problem: 'newer-version',
    });
    vi.stubGlobal('DecompressionStream', undefined);
    expect((await importLayoutLink(link)).problem).toBe('unsupported');
  });
});
