/**
 * Focused tests for the layoutAdapter's read paths and the change-event
 * suppression on `applyRemote`. Engine-level integration coverage of the
 * full apply-remote flow (UI re-render, library entry upsert) lives in
 * PR 4b's engine tests, where the integration is meaningful.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { queueLibraryWrite, useLayoutStore, useLibraryStore } from '@/core/store';
import { setLibraryWithoutLost, setStoredLibrary } from '@/core/store/library';
import type { LayoutEntry, LayoutId, LayoutLibrary } from '@/core/types';
import type * as Storage from '@/core/storage';

const loadLayoutAsyncMock = vi.fn();
const savePulledLayoutMock = vi.fn();
const loadLibraryAsyncMock = vi.fn();
const computePreviewMock = vi.fn();

vi.mock('@/core/storage', async (importOriginal) => ({
  ...(({ forgetUnmadeDelete, isUnmadeDelete, noteUnmadeDelete }: typeof Storage) => ({
    forgetUnmadeDelete,
    isUnmadeDelete,
    noteUnmadeDelete,
  }))(await importOriginal<typeof Storage>()),
  loadLayoutAsync: (id: string) => loadLayoutAsyncMock(id),
  savePulledLayout: (...args: unknown[]) => savePulledLayoutMock(...args),
  saveLibraryOverStored: (library: unknown, change: (current: unknown) => unknown) =>
    Promise.resolve({ ok: true, value: change(library) }),
  loadLibraryAsync: () => loadLibraryAsyncMock(),
  computePreview: (layout: unknown) => computePreviewMock(layout),
}));

import { layoutAdapter, normalizeIncomingLayout } from './layoutAdapter';
import { LAYOUT_SCHEMA_VERSION } from '../payloadKey';
import type { Bin, Layout } from '@/core/types';
import { baseplateDesignId, gridUnits, categoryId, heightUnits } from '@/core/types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { validateShareLayout } from '../../../../api/_lib/validation';
import type { AdapterChange } from './types';

const minimalLayout = (name: string): { name: string } => ({ name });

function setLibrary(entries: LayoutEntry[]): void {
  const library: LayoutLibrary = {
    version: '1.0',
    activeLayoutId: entries[0]?.id ?? (null as unknown as LayoutId),
    settings: {},
    entries,
  };
  useLibraryStore.setState({ library });
}

function entry(id: string, modifiedAt: number, name = 'L'): LayoutEntry {
  return {
    id: id as unknown as LayoutId,
    name,
    createdAt: modifiedAt,
    modifiedAt,
  } as LayoutEntry;
}

beforeEach(() => {
  vi.clearAllMocks();
  savePulledLayoutMock.mockImplementation((_id, _layout, library) =>
    Promise.resolve({ ok: true, value: library })
  );
  setLibrary([entry('lay-1', 1000)]);
});

describe('layoutAdapter.list', () => {
  it('returns one SyncableItem per library entry, with payload from storage', async () => {
    setLibrary([entry('a', 100), entry('b', 200)]);
    loadLayoutAsyncMock.mockImplementation(async (id) => minimalLayout(id));

    const items = await layoutAdapter.list();
    expect(items.map((i) => i.id).sort()).toEqual(['a', 'b']);
    expect(items.find((i) => i.id === 'a')?.modifiedAt).toBe(100);
    expect(items.find((i) => i.id === 'b')?.modifiedAt).toBe(200);
  });

  it('skips entries whose payload is missing from storage', async () => {
    setLibrary([entry('present', 100), entry('orphan', 200)]);
    loadLayoutAsyncMock.mockImplementation(async (id) =>
      id === 'present' ? minimalLayout(id) : null
    );

    const items = await layoutAdapter.list();
    expect(items.map((i) => i.id)).toEqual(['present']);
  });
});

describe('layoutAdapter placement', () => {
  it('sends the entry’s folder on the wire, over whatever the document carries', async () => {
    setLibrary([{ ...entry('lay-1', 1000), folderId: 'folder_1_abc' }]);
    loadLayoutAsyncMock.mockResolvedValue({ ...minimalLayout('L'), folderId: 'folder_stale' });
    const listed = await layoutAdapter.list();
    expect((listed[0].payload as { folderId?: string | null }).folderId).toBe('folder_1_abc');
    const got = await layoutAdapter.get('lay-1');
    expect((got?.payload as { folderId?: string | null }).folderId).toBe('folder_1_abc');
  });

  it('sends null for a layout at the root', async () => {
    loadLayoutAsyncMock.mockResolvedValue(minimalLayout('L'));
    const got = await layoutAdapter.get('lay-1');
    expect((got?.payload as { folderId?: string | null }).folderId).toBeNull();
  });

  it('files a pulled layout by its wire folder and keeps the folder off the document', async () => {
    computePreviewMock.mockReturnValue({ binCount: 0 });
    await layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: {
        ...minimalLayout('Renamed'),
        bins: [],
        folderId: 'folder_1_abc',
      } as unknown as Layout,
      modifiedAt: 2000,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });
    const saved = useLibraryStore.getState().library.entries.find((e) => e.id === 'lay-1');
    expect(saved?.folderId).toBe('folder_1_abc');
    expect(savePulledLayoutMock.mock.calls[0][1]).not.toHaveProperty('folderId');
  });
});

describe('layoutAdapter.applyRemote — a layout that another device found again', () => {
  it('is new here now, and keeps the time that sync compares', async () => {
    computePreviewMock.mockReturnValue({ binCount: 0 });
    const before = Date.now();
    await layoutAdapter.applyRemote({
      id: 'found',
      payload: { ...minimalLayout('Found'), bins: [] } as unknown as Layout,
      modifiedAt: 1,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });

    const saved = useLibraryStore.getState().library.entries.find((e) => e.id === 'found');
    expect(saved?.modifiedAt).toBe(1);
    expect(saved?.createdAt).toBeGreaterThanOrEqual(before);
  });
});

describe('layoutAdapter.applyRemote — when the copy cannot be stored', () => {
  const remote = {
    id: 'lay-1',
    payload: { ...minimalLayout('Renamed'), bins: [] } as unknown as Layout,
    modifiedAt: 2000,
    schemaVersion: LAYOUT_SCHEMA_VERSION,
  };

  beforeEach(() => {
    computePreviewMock.mockReturnValue({ binCount: 0 });
    savePulledLayoutMock.mockResolvedValue({ ok: false, error: { code: 'STORAGE_UNAVAILABLE' } });
  });

  // A pull compares the times in memory, so without this it would not try again.
  it('leaves the entry as it was, and sends nothing', async () => {
    const changes: AdapterChange[] = [];
    const stop = layoutAdapter.subscribe((change) => changes.push(change));
    await expect(layoutAdapter.applyRemote(remote)).rejects.toThrow('savePulledLayout');
    await expect(layoutAdapter.applyRemote({ ...remote, id: 'new' })).rejects.toThrow();
    stop();

    expect(useLibraryStore.getState().library.entries).toEqual([entry('lay-1', 1000)]);
    expect(changes).toEqual([]);
  });

  it('keeps a change that landed during the save', async () => {
    const renamed = entry('lay-1', 3000, 'Edited here');
    savePulledLayoutMock.mockImplementation(async () => {
      setLibrary([renamed]);
      return { ok: false, error: { code: 'STORAGE_UNAVAILABLE' } };
    });
    await expect(layoutAdapter.applyRemote(remote)).rejects.toThrow('savePulledLayout');
    expect(useLibraryStore.getState().library.entries).toEqual([renamed]);
  });
});

describe('layoutAdapter.applyRemote — copies the server stored before schema 2', () => {
  const plate = { magnetHoles: false, magnetDiameter: 6, magnetDepth: 2, paddingBack: 21 };
  const local = {
    ...minimalLayout('Mine'),
    bins: [],
    drawer: {
      width: 12.5,
      depth: 11.5,
      height: 12.57,
      measuredMm: { width: 541, depth: 496, height: 88 },
    },
    baseplateParams: plate,
    activeBaseplateId: 'baseplate_1700000000000_ab12cd',
  };
  const stripped = {
    ...minimalLayout('Renamed elsewhere'),
    bins: [],
    drawer: { width: 12.5, depth: 11.5, height: 12.57 },
  };

  beforeEach(() => {
    computePreviewMock.mockReturnValue({ binCount: 0 });
  });

  const savedLayout = (): Record<string, unknown> =>
    savePulledLayoutMock.mock.calls[0][1] as Record<string, unknown>;

  it('keeps this device’s measurement, plate settings and link that an older copy lost', async () => {
    loadLayoutAsyncMock.mockResolvedValue(local);
    await layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: stripped as unknown as Layout,
      modifiedAt: 2000,
      schemaVersion: 1,
    });

    expect(savedLayout()).toMatchObject({
      name: 'Renamed elsewhere',
      drawer: { width: 12.5, measuredMm: { width: 541, depth: 496, height: 88 } },
      baseplateParams: plate,
      activeBaseplateId: 'baseplate_1700000000000_ab12cd',
    });
  });

  it('restores the measurement before clipping the drawer outline to it', async () => {
    const outline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 110, y: 0 },
        { x: 110, y: 110 },
        { x: 0, y: 110 },
      ],
    };
    loadLayoutAsyncMock.mockResolvedValue({
      ...local,
      gridUnitMm: 42,
      drawer: { width: 2, depth: 2, height: 3, outline, measuredMm: { width: 120, depth: 120 } },
    });
    await layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: {
        ...stripped,
        gridUnitMm: 42,
        drawer: { width: 2, depth: 2, height: 3, outline },
      } as unknown as Layout,
      modifiedAt: 2000,
      schemaVersion: 1,
    });

    const drawer = savedLayout().drawer as { outline?: typeof outline };
    expect(Math.max(...(drawer.outline?.vertices ?? []).map((v) => v.x))).toBe(110);
  });

  it('treats a copy with no version as an older one', async () => {
    loadLayoutAsyncMock.mockResolvedValue(local);
    await layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: stripped as unknown as Layout,
      modifiedAt: 2000,
    });

    expect(savedLayout()).toMatchObject({ baseplateParams: plate });
  });

  it('takes a schema-2 copy’s drawer fields as they are, so a measurement cleared elsewhere stays cleared', async () => {
    loadLayoutAsyncMock.mockResolvedValue(local);
    await layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: stripped as unknown as Layout,
      modifiedAt: 2000,
      schemaVersion: 2,
    });

    expect(savedLayout()).not.toHaveProperty('baseplateParams');
    expect(savedLayout()).not.toHaveProperty('activeBaseplateId');
    expect(savedLayout().drawer).not.toHaveProperty('measuredMm');
  });

  it('leaves a first pull alone when this device has no copy', async () => {
    loadLayoutAsyncMock.mockResolvedValue(null);
    await layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: stripped as unknown as Layout,
      modifiedAt: 2000,
      schemaVersion: 1,
    });

    expect(savedLayout()).not.toHaveProperty('baseplateParams');
  });
});

describe('layoutAdapter.applyRemote — copies the server stored before schema 3', () => {
  const fit = {
    clearanceHeight: heightUnits(2),
    extendToMargin: true,
    marginTaper: { profile: 'chamfer' as const, bandHeight: 10 },
    overhang: { left: 0, right: 10.5, front: 0, back: 0 },
  };
  const bin = (id: string, x: number, extra: Partial<Bin> = {}): Bin =>
    ({
      id,
      layerId: 'layer-1',
      x,
      y: 0,
      width: 2,
      depth: 2,
      height: 3,
      category: 'cat-1',
      label: '',
      notes: '',
      ...extra,
    }) as unknown as Bin;
  const local = {
    ...minimalLayout('Mine'),
    drawer: { width: 12, depth: 12, height: 12, measuredMm: { width: 520, depth: 510 } },
    bins: [bin('a', 0, fit), bin('b', 4, fit)],
  };

  beforeEach(() => {
    computePreviewMock.mockReturnValue({ binCount: 2 });
    loadLayoutAsyncMock.mockResolvedValue(local);
  });

  afterEach(() => {
    loadLayoutAsyncMock.mockReset();
  });

  const savedBins = (): Record<string, unknown>[] =>
    (savePulledLayoutMock.mock.calls[0][1] as { bins: Record<string, unknown>[] }).bins;

  const pull = (bins: Bin[], schemaVersion: number, drawer: object = local.drawer): Promise<void> =>
    layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: { ...minimalLayout('Mine'), drawer, bins } as unknown as Layout,
      modifiedAt: 2000,
      schemaVersion,
    });

  it('keeps this device’s drawer-fit fields that a schema-2 copy lost, matched by bin id', async () => {
    await pull([bin('a', 0)], 2);
    expect(savedBins()[0]).toMatchObject(fit);
  });

  it('drops the overhang of a bin the copy moved, since it held only where it was', async () => {
    await pull([bin('b', 6)], 2);
    expect(savedBins()[0]).not.toHaveProperty('overhang');
    expect(savedBins()[0]).toMatchObject({ clearanceHeight: 2, extendToMargin: true });
  });

  it('lets a value the copy carries win over this device’s', async () => {
    await pull([bin('a', 0, { clearanceHeight: heightUnits(5) })], 2);
    expect(savedBins()[0]).toMatchObject({ clearanceHeight: 5 });
  });

  it('lets a schema-2 copy that turned the margin off win over this device’s', async () => {
    await pull([bin('a', 0, { extendToMargin: false })], 2);
    expect(savedBins()[0]).toMatchObject({ extendToMargin: false });
  });

  it('leaves a bin this device has never seen alone', async () => {
    await pull([bin('new', 8)], 2);
    expect(savedBins()[0]).not.toHaveProperty('clearanceHeight');
    expect(savedBins()[0]).not.toHaveProperty('overhang');
  });

  it('restores both drawer and bin fields from a schema-1 copy', async () => {
    await pull([bin('a', 0)], 1, { width: 12, depth: 12, height: 12 });
    const saved = savePulledLayoutMock.mock.calls[0][1] as { drawer: Record<string, unknown> };
    expect(saved.drawer).toHaveProperty('measuredMm');
    expect(savedBins()[0]).toMatchObject(fit);
  });

  it('takes a schema-3 copy’s drawer-fit fields as they are, so one cleared elsewhere stays cleared', async () => {
    await pull([bin('a', 0)], 3);
    for (const key of Object.keys(fit)) expect(savedBins()[0]).not.toHaveProperty(key);
  });
});

describe('layoutAdapter.applyRemote — copies the server stored before schema 4', () => {
  const items = [{ id: 'i1', name: 'M3 screws', qty: 40 }];
  const bin = (id: string, extra: Partial<Bin> = {}): Bin =>
    ({
      id,
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 2,
      depth: 2,
      height: 3,
      category: 'cat-1',
      label: '',
      notes: '',
      ...extra,
    }) as unknown as Bin;
  const local = {
    ...minimalLayout('Mine'),
    drawer: { width: 12, depth: 12, height: 12 },
    bins: [bin('a', { items, clearanceHeight: heightUnits(2) })],
  };

  beforeEach(() => {
    computePreviewMock.mockReturnValue({ binCount: 1 });
    loadLayoutAsyncMock.mockResolvedValue(local);
  });

  afterEach(() => {
    loadLayoutAsyncMock.mockReset();
  });

  const pull = (bins: Bin[], schemaVersion: number): Promise<void> =>
    layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: { ...minimalLayout('Mine'), drawer: local.drawer, bins } as unknown as Layout,
      modifiedAt: 2000,
      schemaVersion,
    });

  const savedBin = (): Record<string, unknown> =>
    (savePulledLayoutMock.mock.calls[0][1] as { bins: Record<string, unknown>[] }).bins[0];

  it('keeps this device’s items that a schema-3 copy lost, and nothing else', async () => {
    await pull([bin('a')], 3);
    expect(savedBin()).toMatchObject({ items });
    expect(savedBin()).not.toHaveProperty('clearanceHeight');
  });

  it('takes a current copy as it is, so items cleared elsewhere stay cleared', async () => {
    await pull([bin('a')], LAYOUT_SCHEMA_VERSION);
    expect(savedBin()).not.toHaveProperty('items');
  });
});

describe('layoutAdapter.applyRemote — copies the server stored before schema 5', () => {
  const slant = { angleDeg: 40, side: 'back' as const, endSupport: true };
  const bin = (id: string, extra: Partial<Bin> = {}): Bin =>
    ({
      id,
      layerId: 'layer-1',
      x: 0,
      y: 0,
      width: 2,
      depth: 2,
      height: 3,
      category: 'cat-1',
      label: '',
      notes: '',
      ...extra,
    }) as unknown as Bin;
  const local = {
    ...minimalLayout('Mine'),
    drawer: { width: 12, depth: 12, height: 12 },
    bins: [bin('a', { slant, items: [{ id: 'i1', name: 'Pens' }] })],
  };

  beforeEach(() => {
    computePreviewMock.mockReturnValue({ binCount: 1 });
    loadLayoutAsyncMock.mockResolvedValue(local);
  });

  afterEach(() => {
    loadLayoutAsyncMock.mockReset();
  });

  const pull = (bins: Bin[], schemaVersion: number): Promise<void> =>
    layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: { ...minimalLayout('Mine'), drawer: local.drawer, bins } as unknown as Layout,
      modifiedAt: 2000,
      schemaVersion,
    });

  const savedBin = (): Record<string, unknown> =>
    (savePulledLayoutMock.mock.calls[0][1] as { bins: Record<string, unknown>[] }).bins[0];

  it('keeps this device’s slant that a schema-4 copy lost, but not the items it carried', async () => {
    await pull([bin('a')], 4);
    expect(savedBin()).toMatchObject({ slant });
    expect(savedBin()).not.toHaveProperty('items');
  });

  it('takes a current copy as it is, so a slant cleared elsewhere stays cleared', async () => {
    await pull([bin('a')], LAYOUT_SCHEMA_VERSION);
    expect(savedBin()).not.toHaveProperty('slant');
  });
});

describe('layoutAdapter.get', () => {
  it('returns null when the entry is absent', async () => {
    expect(await layoutAdapter.get('not-here')).toBe(null);
  });

  it('returns null when storage lacks the payload', async () => {
    loadLayoutAsyncMock.mockResolvedValueOnce(null);
    expect(await layoutAdapter.get('lay-1')).toBe(null);
  });

  it('returns id + modifiedAt + payload on success', async () => {
    loadLayoutAsyncMock.mockResolvedValueOnce(minimalLayout('lay-1'));
    const item = await layoutAdapter.get('lay-1');
    expect(item?.id).toBe('lay-1');
    expect(item?.modifiedAt).toBe(1000);
  });

  it.each([
    ['another tab saved later', 'lay-1', 3000, 3000],
    ['another tab made', 'lay-2', 3000, 3000],
    ['this tab saved later', 'lay-1', 500, 1000],
  ])('gives the time of the stored save for a layout that %s', async (_label, id, stored, time) => {
    const { library } = useLibraryStore.getState();
    loadLibraryAsyncMock.mockResolvedValueOnce({ ...library, entries: [entry(id, stored)] });
    loadLayoutAsyncMock.mockResolvedValueOnce(minimalLayout('Stored'));
    const item = await layoutAdapter.get(id);
    expect([item?.payload.name, item?.modifiedAt]).toEqual(['Stored', time]);
  });
});

describe('layoutAdapter.subscribe', () => {
  it('emits a put change when an entry is added to the library', () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));

    setLibrary([entry('lay-1', 1000), entry('lay-2', 2000)]);

    expect(events).toEqual([{ kind: 'put', id: 'lay-2', modifiedAt: 2000 }]);
    unsubscribe();
  });

  it('emits a put change when modifiedAt changes', () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));

    setLibrary([entry('lay-1', 5000)]);

    expect(events).toEqual([{ kind: 'put', id: 'lay-1', modifiedAt: 5000 }]);
    unsubscribe();
  });

  it('emits a delete change when an entry vanishes', () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));

    setLibrary([]);

    expect(events).toEqual([expect.objectContaining({ kind: 'delete', id: 'lay-1' })]);
    unsubscribe();
  });

  it('gives a delete a time after an edit that is ahead of the clock', () => {
    const ahead = Date.now() + 3_600_000;
    setLibrary([entry('lay-1', ahead)]);
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));

    setLibrary([]);

    expect(events).toEqual([{ kind: 'delete', id: 'lay-1', modifiedAt: ahead + 1 }]);
    unsubscribe();
  });

  it('does not emit when modifiedAt is unchanged (no-op store updates)', () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));

    // Same content; Zustand notifies subscribers even on identity changes.
    setLibrary([entry('lay-1', 1000)]);

    expect(events).toEqual([]);
    unsubscribe();
  });

  it('unsubscribe stops emitting further changes', () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));
    unsubscribe();

    setLibrary([entry('lay-1', 9999)]);
    expect(events).toEqual([]);
  });

  it('leaves out the saves that come from storage, and goes on from them', () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));
    const { library } = useLibraryStore.getState();

    setStoredLibrary({ ...library, entries: [entry('lay-2', 2000), entry('lay-3', 3000)] });
    setLibrary([entry('lay-2', 2000), entry('lay-3', 3000)]);
    expect(events.map(({ kind, id }) => `${kind}:${id}`)).toEqual(['delete:lay-1']);

    setLibrary([entry('lay-2', 2000), entry('lay-3', 4000)]);
    expect(events.slice(1)).toEqual([{ kind: 'put', id: 'lay-3', modifiedAt: 4000 }]);
    unsubscribe();
  });

  it('does not report a layout that got lost here as deleted', () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));
    const { library } = useLibraryStore.getState();

    setLibraryWithoutLost({ ...library, entries: [entry('lay-2', 2000)] });
    expect(events).toEqual([{ kind: 'put', id: 'lay-2', modifiedAt: 2000 }]);

    setLibrary([]);
    expect(events.slice(1)).toEqual([expect.objectContaining({ kind: 'delete', id: 'lay-2' })]);
    unsubscribe();
  });

  it('reports the change of this tab in a library that comes from storage', () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));
    const { library } = useLibraryStore.getState();

    setStoredLibrary(
      { ...library, entries: [entry('lay-1', 2000), entry('lay-2', 2000)] },
      (id) => id === 'lay-1'
    );

    expect(events).toEqual([{ kind: 'put', id: 'lay-1', modifiedAt: 2000 }]);
    unsubscribe();
  });
});

describe('layoutAdapter.applyRemote — echo suppression', () => {
  it('does not emit a listener event for the id being remote-applied', async () => {
    setLibrary([entry('echo-1', 1000)]);
    computePreviewMock.mockReturnValue({ binCount: 0 });

    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));

    await layoutAdapter.applyRemote({
      id: 'echo-1',
      payload: { name: 'Remote', bins: [] } as unknown as Layout,
      modifiedAt: 5000,
    });

    expect(events.filter((e) => e.id === 'echo-1')).toEqual([]);
    unsubscribe();
  });

  it('does not emit a listener event for applyRemoteDelete', async () => {
    setLibrary([entry('echo-2', 1000)]);

    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));

    await layoutAdapter.applyRemoteDelete('echo-2');

    expect(events.filter((e) => e.id === 'echo-2')).toEqual([]);
    unsubscribe();
  });
});

describe('layoutAdapter while a library write is in flight', () => {
  // The write in flight read the library before the pull, and adds a copy.
  function holdLibraryWrite(): { release: () => void; done: Promise<void> } {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const done = queueLibraryWrite(async (library) => {
      await gate;
      useLibraryStore
        .getState()
        .setLibrary({ ...library, entries: [...library.entries, entry('local-copy', 1500)] });
    });
    return { release, done };
  }

  const ids = (): string[] => useLibraryStore.getState().library.entries.map((e) => e.id);
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    computePreviewMock.mockReturnValue({ binCount: 0 });
  });

  it('adds a pulled layout to the library that write stores, without an echo', async () => {
    const events: AdapterChange[] = [];
    const unsubscribe = layoutAdapter.subscribe((c) => events.push(c));
    const held = holdLibraryWrite();

    const applied = layoutAdapter.applyRemote({
      id: 'remote-1',
      payload: { name: 'Remote', bins: [] } as unknown as Layout,
      modifiedAt: 5000,
    });
    await settle();
    held.release();
    await Promise.all([held.done, applied]);
    unsubscribe();

    expect(ids()).toEqual(['lay-1', 'local-copy', 'remote-1']);
    expect(events.filter((e) => e.id === 'remote-1')).toEqual([]);
  });

  it('removes a layout deleted elsewhere from the library that write stores', async () => {
    const held = holdLibraryWrite();

    const deleted = layoutAdapter.applyRemoteDelete('lay-1');
    await settle();
    held.release();
    await Promise.all([held.done, deleted]);

    expect(ids()).toEqual(['local-copy']);
  });
});

describe('layoutAdapter.applyRemote beside a local save', () => {
  it.each([
    ['keeps the local copy when it is newer', 2001, true],
    ['takes a remote copy with the same time', 2000, false],
  ])('%s, as it is when the queue reaches the pull', async (_label, savedAt, kept) => {
    computePreviewMock.mockReturnValue({ binCount: 0 });
    loadLayoutAsyncMock.mockResolvedValue(minimalLayout('Local'));
    const saving = queueLibraryWrite(async () => {
      await Promise.resolve();
      setLibrary([entry('lay-1', savedAt, 'Local')]);
    });
    const onKeptLocal = vi.fn();
    await layoutAdapter.applyRemote(
      {
        id: 'lay-1',
        payload: { name: 'Remote', bins: [] } as unknown as Layout,
        modifiedAt: 2000,
        schemaVersion: LAYOUT_SCHEMA_VERSION,
      },
      onKeptLocal
    );
    await saving;

    const [held] = useLibraryStore.getState().library.entries;
    expect([held.name, held.modifiedAt]).toEqual([kept ? 'Local' : 'Remote', savedAt]);
    expect(savePulledLayoutMock).toHaveBeenCalledTimes(kept ? 0 : 1);
    expect(onKeptLocal).toHaveBeenCalledTimes(kept ? 1 : 0);
  });
});

describe('layoutAdapter.applyRemote on the undo steps of the open layout', () => {
  const testBin = createTestBin();
  const plate = { baseplateParams: DEFAULT_BASEPLATE_PARAMS };

  beforeEach(() => {
    resetAllStores();
    setLibrary([entry('lay-1', 1000)]);
    computePreviewMock.mockReturnValue({ binCount: 1 });
  });

  const show = (layout: Layout): void =>
    useLayoutStore.getState().importLayout(layout, 'lay-1' as LayoutId, 'init');

  const edit = (changes: Partial<Layout>): void => {
    const { layout } = useLayoutStore.getState();
    useHistoryStore.getState().push(layout);
    useLayoutStore.setState({ layout: { ...layout, ...changes } });
  };

  const pullFromServer = async (changes: Partial<Layout> = {}): Promise<void> => {
    const sent = { ...useLayoutStore.getState().layout, ...changes, folderId: 'folder_1_abc' };
    const json = JSON.stringify(sent);
    const checked = validateShareLayout(JSON.parse(json), json.length);
    if (!checked.valid) throw new Error(checked.error.message);
    await layoutAdapter.applyRemote({
      id: 'lay-1',
      payload: JSON.parse(JSON.stringify(checked.layout)) as Layout,
      modifiedAt: 2000,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });
    expect(useLibraryStore.getState().library.entries[0].folderId).toBe('folder_1_abc');
  };

  it.each<[string, Partial<Bin>, Partial<Bin>]>([
    ['locked', { locked: true }, { locked: false }],
    ['printed', { printed: true }, { printed: false }],
    ['halfTurned', { halfTurned: true }, { halfTurned: false }],
    ['a custom property', { customProperties: { Color: 'Red' } }, { customProperties: {} }],
  ])(
    'keeps them when only the folder changed after %s went on and off',
    async (_label, on, off) => {
      show(createTestLayout({ bins: [testBin] }));
      edit({ bins: [{ ...testBin, ...on }] });
      edit({ bins: [{ ...testBin, ...off }] });
      const { past } = useHistoryStore.getState();

      await pullFromServer();

      expect(past).toHaveLength(2);
      expect(useHistoryStore.getState().past).toEqual(past);
    }
  );

  it('keeps them when only the folder changed after the baseplate was detached', async () => {
    show(createTestLayout({ ...plate, activeBaseplateId: baseplateDesignId('baseplate_1_abc') }));
    edit({ activeBaseplateId: null });
    const { past } = useHistoryStore.getState();

    await pullFromServer();

    expect(past).toHaveLength(1);
    expect(useHistoryStore.getState().past).toEqual(past);
  });

  it.each<[string, Partial<Layout>]>([
    ['locked a bin', { bins: [{ ...testBin, locked: true }] }],
    ['marked a bin as printed', { bins: [{ ...testBin, printed: true }] }],
    ['turned a bin', { bins: [{ ...testBin, halfTurned: true }] }],
    ['added a custom property', { bins: [{ ...testBin, customProperties: { Color: 'Red' } }] }],
    ['linked a baseplate', { activeBaseplateId: baseplateDesignId('baseplate_1_abc') }],
    ['labelled a bin', { bins: [{ ...testBin, label: 'Screws' }] }],
  ])('clears them when the other device %s', async (_label, changes) => {
    show(createTestLayout({ ...plate, activeBaseplateId: null }));
    edit({ bins: [{ ...testBin, locked: false, printed: false }] });

    await pullFromServer(changes);

    expect(useHistoryStore.getState().past).toEqual([]);
  });
});

describe('normalizeIncomingLayout', () => {
  function bin(overrides: Partial<Bin> & { notes?: unknown; label?: unknown } = {}): Bin {
    return {
      id: 'b1',
      layerId: 'lay-1',
      x: 0,
      y: 0,
      width: 1,
      depth: 1,
      height: 1,
      category: 'cat-1',
      label: '',
      notes: '',
      ...overrides,
    } as Bin;
  }
  const layoutWith = (bins: Bin[]): Layout => ({ bins }) as unknown as Layout;

  it('defaults missing notes and label to empty string', () => {
    const out = normalizeIncomingLayout(layoutWith([bin({ notes: undefined, label: undefined })]));
    expect(out.bins[0].notes).toBe('');
    expect(out.bins[0].label).toBe('');
  });

  it('returns the same reference when every bin is already valid', () => {
    // Reference equality matters: without it every poll cycle reallocates
    // the bin array and churns downstream shallow-equality selectors.
    const layout = layoutWith([bin({ notes: 'hi', label: 'screws' })]);
    expect(normalizeIncomingLayout(layout)).toBe(layout);
  });

  it('preserves other bin fields when healing', () => {
    const out = normalizeIncomingLayout(
      layoutWith([
        bin({ x: gridUnits(5), y: gridUnits(7), category: categoryId('tools'), notes: undefined }),
      ])
    );
    expect(out.bins[0]).toMatchObject({ x: 5, y: 7, category: 'tools', notes: '' });
  });
});
