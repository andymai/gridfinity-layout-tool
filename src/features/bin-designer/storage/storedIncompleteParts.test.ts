// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { designId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { useDesignerInit } from '@/features/bin-designer/hooks/useDesignerInit';
import {
  clearDesigns,
  listDesigns,
  loadDesign,
  setActiveDesignId,
} from '@/features/bin-designer/storage/DesignerStorage';
import { DESIGNS_STORE, getDb } from '@/features/bin-designer/storage/designerDb';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { DEFAULT_TRAY_BOTTOM } from '@/features/bin-designer/types/base';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { toStorable } from '@/features/bin-designer/utils/storableParams';
import { editorIsAhead } from '@/features/bin-designer/utils/writeOverDesign';
import { expectOk, resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/hooks/useDesignerRouting', () => ({
  useDesignerRouting: () => ({ designIdFromUrl: null, syncUrlToDesign: () => {} }),
}));

type Json = Record<string, unknown>;

const ID = designId('incomplete');
const SIDES = { left: 4, right: 4, front: 4, back: 4 };
const POCKET = { x: 1, y: 2, width: 10, depth: 12, cutDepth: 4 };
const NO_FLARE = { left: 0, right: 0, front: 0, back: 0 };
const NO_EDGES = { left: false, right: false, front: false, back: false };

const PARTS: [string, Json, (params: BinParams) => unknown, unknown][] = [
  [
    'a taper with only a left side',
    { overhang: { ...SIDES, taper: { left: 3 } } },
    (p) => p.overhang?.taper,
    { profile: 'chamfer', bandHeight: 0, ...NO_FLARE, left: 3 },
  ],
  [
    'a custom grid with no cells',
    { slotConfig: { ...DEFAULT_BIN_PARAMS.slotConfig, customGrid: { cols: 2, rows: 1 } } },
    (p) => p.slotConfig.customGrid,
    undefined,
  ],
  [
    'a tray with one setting',
    { base: { ...DEFAULT_BIN_PARAMS.base, trayBottom: { extraHeightMm: 2 } } },
    (p) => p.base.trayBottom,
    { ...DEFAULT_TRAY_BOTTOM, extraHeightMm: 2 },
  ],
  [
    'a tray with a null setting',
    { base: { ...DEFAULT_BIN_PARAMS.base, trayBottom: { extraHeightMm: null } } },
    (p) => p.base.trayBottom,
    DEFAULT_TRAY_BOTTOM,
  ],
  [
    'pockets with no id, no shape and one scooped edge',
    { cutouts: [{ ...POCKET, scoopEdges: { left: true } }, POCKET] },
    (p) => p.cutouts.map(({ id, shape, scoopEdges }) => ({ id, shape, scoopEdges })),
    [
      { id: 'shape-1', shape: 'rectangle', scoopEdges: { ...NO_EDGES, left: true } },
      { id: 'shape-2', shape: 'rectangle', scoopEdges: undefined },
    ],
  ],
  [
    'an insert with no size',
    { inserts: [{ id: 'a', shape: 'circle', x: 5, y: 5 }] },
    (p) => p.inserts,
    [{ id: 'a', shape: 'circle', x: 5, y: 5, width: 20, depth: 20, cutDepth: 5 }],
  ],
];

async function store(changes: Json): Promise<SavedDesign> {
  const row = {
    id: ID,
    name: 'Incomplete',
    params: { ...DEFAULT_BIN_PARAMS, ...changes },
    thumbnail: null,
    exportFileNameConfig: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as SavedDesign;
  await (await getDb()).put(DESIGNS_STORE, row);
  return row;
}

const load = async () => {
  const design = expectOk(await loadDesign(ID));
  return { ...design, params: design.params as BinParams };
};

beforeEach(async () => {
  resetAllStores();
  useDesignerStore.getState().newDesign();
  localStorage.clear();
  await clearDesigns();
});

describe.each(PARTS)('a stored design with %s', (_label, changes, read, expected) => {
  it('loads and lists with the part complete, and stays as it is in storage', async () => {
    const row = await store(changes);
    const { params } = await load();
    const [listed] = expectOk(await listDesigns());

    expect(read(params)).toEqual(expected);
    expect(listed.params).toEqual(params);
    expect(toStorable(params)?.params).toEqual(params);
    expect(await (await getDb()).get(DESIGNS_STORE, ID)).toEqual(row);
  });

  it('counts as not edited when it opens at the start', async () => {
    await store(changes);
    setActiveDesignId(ID);

    renderHook(() => useDesignerInit());
    await waitFor(() => expect(useDesignerStore.getState().currentDesignId).toBe(ID));

    expect(editorIsAhead(await load())).toBe(false);
  });

  it('counts as not edited after a restore of a version with the same part', async () => {
    const row = await store(changes);
    useDesignerStore.getState().loadDesign(await load());

    useDesignerStore.getState().restoreVersion({ name: row.name, params: row.params });

    expect(read(useDesignerStore.getState().params)).toEqual(expected);
    expect(editorIsAhead(await load())).toBe(false);
  });
});

it('counts as not edited while the editor holds the part as it is stored', async () => {
  const { params } = await store({
    base: { ...DEFAULT_BIN_PARAMS.base, trayBottom: { extraHeightMm: 2 } },
  });
  useDesignerStore.setState({ currentDesignId: ID, params });

  expect(editorIsAhead(await load())).toBe(false);
});
