// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareRead, prepareReads } from './reads';

const id = 'a1b2c3d4-0000-4000-8000-000000000001';
const layout = {
  version: '1.0',
  name: 'Desk drawer',
  drawer: { width: 4, depth: 3, height: 12 },
  printBedSize: 256,
  gridUnitMm: 42,
  heightUnitMm: 7,
  categories: [{ id: 'cat1', name: 'Screws', color: '#f87171' }],
  layers: [{ id: 'layer1', name: 'Layer 1', height: 3 }],
  bins: [
    {
      id: 'b1',
      layerId: 'layer1',
      x: 0,
      y: 0,
      width: 1,
      depth: 1,
      height: 3,
      category: 'cat1',
      label: 'M3 screws',
      notes: 'private note',
    },
  ],
};
const library = {
  version: '1.0',
  activeLayoutId: id,
  settings: {},
  entries: [
    {
      id,
      name: 'Desk drawer',
      createdAt: 1,
      modifiedAt: 2,
      preview: { drawerWidth: 4, drawerDepth: 3, drawerHeight: 12, binCount: 1, layerCount: 1 },
    },
  ],
};

describe('a read in the docs', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('gridfinity-library-v1', JSON.stringify(library));
    localStorage.setItem(`gridfinity-layout-${id}`, JSON.stringify(layout));
  });

  it('reads the open layout and shows what Allow would send, without its notes', async () => {
    const call = await prepareRead({ id: 'c', name: 'read_my_layout', input: {} });
    expect(call).toMatchObject({ title: 'Your layout “Desk drawer”', unavailable: false });
    expect(call.preview).toContain('"M3 screws"');
    expect(JSON.stringify(call.data)).not.toContain('private note');
  });

  it('marks a read as unavailable when the browser blocks storage', async () => {
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    try {
      const call = await prepareRead({ id: 'c', name: 'read_my_settings', input: {} });
      expect(call.unavailable).toBe(true);
    } finally {
      blocked.mockRestore();
    }
  });

  it('turns a change that fits the saved layout into a link that opens it in the app', async () => {
    const add = (x: number) => ({
      summary: 'Add a bin',
      ops: [{ op: 'addBin', layer: { id: 'layer1' }, x, y: 0, width: 1, depth: 1, height: 3 }],
    });
    const fits = await prepareRead({ id: 'c', name: 'propose_changes', input: add(2) });
    expect(fits).toMatchObject({ kind: 'change', title: 'Add a bin', unavailable: false });
    const link = (fits.data as { link: string }).link;
    expect(link).toMatch(/\/#changes=v1\./);
    const { decodeChangeLink } = await import('@/shared/changes/changeLink');
    const decoded = await decodeChangeLink(link.slice(link.indexOf('#changes=') + 9));
    expect(decoded).toMatchObject({ ok: true, value: { layoutId: id, summary: 'Add a bin' } });
    // A set that the app refuses goes back to the model with no card.
    const refused = await prepareRead({ id: 'c', name: 'propose_changes', input: add(0) });
    expect(refused.settled).toMatchObject({ outcome: 'refused', change: 1 });
  });

  it('sends back a change that a link to the app cannot carry, such as a drawer margin', async () => {
    const linked = { ...layout, bins: [{ ...layout.bins[0], linkedDesignId: 'd1' }] };
    localStorage.setItem(`gridfinity-layout-${id}`, JSON.stringify(linked));
    const taper = {
      summary: 'Taper the bin',
      ops: [{ op: 'updateBin', bin: { id: 'b1' }, set: { marginTaper: { enabled: true } } }],
    };
    const call = await prepareRead({ id: 'c', name: 'propose_changes', input: taper });
    expect(call.data).toBeNull();
    expect(call.settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('bin inspector'),
    });
  });

  it('gives the inspector advice for a margin before the app rules would name a design', async () => {
    const extend = {
      summary: 'Extend the bin',
      ops: [{ op: 'updateBin', bin: { id: 'b1' }, set: { extendToMargin: true } }],
    };
    const call = await prepareRead({ id: 'c', name: 'propose_changes', input: extend });
    expect(call.settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('bin inspector'),
    });
    expect((call.settled as { reason: string }).reason).not.toContain('set.design');
  });

  it('sends back each set of a request with more than one, as one link opens one set', async () => {
    const add = (x: number) => ({
      summary: 'Add a bin',
      ops: [{ op: 'addBin', layer: { id: 'layer1' }, x, y: 0, width: 1, depth: 1, height: 3 }],
    });
    const calls = await prepareReads([
      { id: 'c1', name: 'propose_changes', input: add(2) },
      { id: 'r', name: 'read_my_layout', input: {} },
      { id: 'c2', name: 'propose_changes', input: add(3) },
    ]);
    const refused = {
      outcome: 'refused',
      change: null,
      reason: expect.stringContaining('one propose_changes call'),
    };
    expect(calls).toMatchObject([
      { id: 'c1', kind: 'change', settled: refused },
      { id: 'r', unavailable: false },
      { id: 'c2', kind: 'change', settled: refused },
    ]);
  });

  it('marks a read that it cannot run as unavailable', async () => {
    expect((await prepareRead({ id: 'c', name: 'delete_everything', input: {} })).unavailable).toBe(
      true
    );
    expect(
      (await prepareRead({ id: 'c', name: 'read_my_layout', input: { x: 1 } })).unavailable
    ).toBe(true);
  });
});
