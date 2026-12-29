// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { useAutoSave } from '@/features/bin-designer/hooks/useAutoSave';
import {
  clearDesigns,
  listDesigns,
  loadDesign,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import { DESIGNS_STORE, getDb } from '@/features/bin-designer/storage/designerDb';
import { designStoreAdapter } from '@/features/bin-designer/storage/designStoreAdapter';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { designAdapter } from '@/features/bin-designer/sync/designAdapter';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { isStorable } from '@/features/bin-designer/utils/storableParams';
import { editorIsAhead } from '@/features/bin-designer/utils/writeOverDesign';
import { loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import { expectOk, resetAllStores } from '@/test/testUtils';

type Json = Record<string, unknown>;

const { params: example } = JSON.parse(
  readFileSync(join(process.cwd(), 'docs/schemas/examples/bin-design-full.json'), 'utf8')
) as { params: Json };

const ID = designId('broken');

const WRONG: [string, Json, (params: BinParams) => unknown, unknown][] = [
  ['a null cellMask', { cellMask: null }, (p) => p.cellMask, undefined],
  ['a cellMask with no cells', { cellMask: { cols: 4, rows: 4 } }, (p) => p.cellMask, undefined],
  ['a text wallThickness', { wallThickness: 'abc' }, (p) => p.wallThickness, 1.2],
  ['a null wallThickness', { wallThickness: null }, (p) => p.wallThickness, 1.2],
  [
    'a null label.depth',
    { label: { ...(example.label as Json), depth: null } },
    (p) => p.label.depth,
    DEFAULT_BIN_PARAMS.label.depth,
  ],
  [
    'a null featureColors.labelTab',
    { featureColors: { ...(example.featureColors as Json), labelTab: null } },
    (p) => p.featureColors.labelTab,
    (example.featureColors as Json).body,
  ],
];

async function store(changes: Json): Promise<Json> {
  const row = {
    id: ID,
    name: 'Broken',
    params: { ...example, ...changes },
    thumbnail: null,
    exportFileNameConfig: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  await (await getDb()).put(DESIGNS_STORE, row);
  return row;
}

const storedRow = async (): Promise<unknown> => (await getDb()).get(DESIGNS_STORE, ID);

beforeEach(async () => {
  resetAllStores();
  useDesignerStore.getState().newDesign();
  localStorage.clear();
  await clearDesigns();
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(WRONG)('a stored design with %s', (_label, changes, read, expected) => {
  it('loads and lists with the default', async () => {
    await store(changes);
    const loaded = expectOk(await loadDesign(ID)).params as BinParams;
    const [listed] = expectOk(await listDesigns());

    expect(read(loaded)).toEqual(expected);
    expect(isStorable(loaded)).toBe(true);
    expect(listed.params).toEqual(loaded);
  });

  it('opens and restores in the editor with the default', async () => {
    const raw = (await store(changes)) as unknown as SavedDesign;

    useDesignerStore.getState().loadDesign(raw);
    expect(read(useDesignerStore.getState().params)).toEqual(expected);
    const loaded = expectOk(await loadDesign(ID));
    expect(editorIsAhead({ ...loaded, params: loaded.params as BinParams })).toBe(false);

    useDesignerStore.getState().newDesign();
    useDesignerStore.getState().restoreVersion({ name: raw.name, params: raw.params });
    expect(read(useDesignerStore.getState().params)).toEqual(expected);
  });

  it('stays as it is in storage after an open without an edit', async () => {
    const row = await store(changes);
    const { unmount } = renderHook(() => useAutoSave());
    const loaded = expectOk(await loadDesign(ID));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

    act(() => useDesignerStore.getState().loadDesign(loaded));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    unmount();
    vi.useRealTimers();

    expect(await storedRow()).toEqual(row);
  });
});

it('keeps each setting that this version does not know after an open and a save', async () => {
  const next = { mode: null, size: 'auto' };
  await store({
    next,
    empty: null,
    wallThickness: null,
    base: { ...(example.base as Json), next: null },
  });

  useDesignerStore.getState().loadDesign(expectOk(await loadDesign(ID)));
  useDesignerStore.getState().setParam('width', 5);
  expectOk(await updateDesignParams(ID, useDesignerStore.getState().params));

  expect(await storedRow()).toMatchObject({
    params: { width: 5, next, empty: null, wallThickness: 1.2, base: { next: null } },
  });
});

it.each([{ x: 3, y: null }, { x: 3 }, { x: 3, y: 'abc' }])(
  'keeps the good axis of a text offset of %j and reads the other as 0',
  async (offset) => {
    const pocket = { id: 'a', shape: 'rectangle', x: 1, y: 2, width: 10, depth: 12, cutDepth: 4 };
    const cutouts = [{ ...pocket, textOffset: offset, textStyle: { offset } }];
    await store({
      label: { ...(example.label as Json), textStyle: { offset } },
      cutouts,
      lid: { ...(example.lid as Json), cutouts },
    });

    const { label, cutouts: pockets, lid } = expectOk(await loadDesign(ID)).params as BinParams;

    const whole = { x: 3, y: 0 };
    expect(label.textStyle?.offset).toEqual(whole);
    for (const [cutout] of [pockets, lid.cutouts ?? []]) {
      expect(cutout).toMatchObject({ textOffset: whole, textStyle: { offset: whole } });
    }
  }
);

it('registers a pulled design with the default for a wrong value', async () => {
  await designAdapter.applyRemote({
    id: ID,
    payload: {
      name: 'Pulled',
      params: { ...example, heightUnitMm: null },
    },
    modifiedAt: 1000,
  });
  const pulled = loadRegistry();

  await designAdapter.applyRemote({
    id: ID,
    payload: {
      name: 'Pulled',
      params: { ...example, heightUnitMm: DEFAULT_BIN_PARAMS.heightUnitMm },
    },
    modifiedAt: 1000,
  });

  expect(pulled).toEqual(loadRegistry());
});

it.each([null, 'wide'])('still refuses a file design with a width of %j', async (width) => {
  expect(await designStoreAdapter.prepareBinParams({ ...example, width })).toBeNull();
});
