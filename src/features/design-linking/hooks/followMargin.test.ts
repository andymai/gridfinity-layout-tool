// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({
  trackDesignCreated: () => {},
  trackEvent: () => {},
}));
import { commandBus, createCommand } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { err, isOk, ok, storageCorrupted, storageUnavailable } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import * as storage from '@/core/storage';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { Bin, DesignId, Layout, OverhangConfig } from '@/core/types';
import { listDesigns, loadDesign, registerDesign, saveDesign } from '@/features/bin-designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb } from '@/features/bin-designer/storage/designerDb';
import * as designerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { createVariant } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { lentMargin, noteLentMargin } from '@/shared/utils/marginLedger';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { marginWants } from '../domain/marginWants';
import type { MarginWants } from '../domain/marginWants';
import { followMargin } from './followMargin';

const HERE = layoutId('here');
const OTHER = layoutId('other');
const nameCopy = (name: string): string => `${name} (drawer edge)`;

const bin = (id: string, x: number, design: DesignId, over: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(1),
    width: gridUnits(2),
    depth: gridUnits(2),
    height: heightUnits(3),
    linkedDesignId: design,
    ...over,
  });

const layoutOf = (bins: Bin[], padding = 8): Layout =>
  createTestLayout({
    drawer: { width: gridUnits(8), depth: gridUnits(4), height: heightUnits(12) },
    baseplateParams: {
      magnetHoles: false,
      magnetDiameter: mm(6),
      magnetDepth: mm(2),
      paddingLeft: mm(padding),
      paddingRight: mm(padding),
      paddingFront: mm(0),
      paddingBack: mm(0),
    },
    bins,
  });

async function design(name: string, over: Partial<BinParams> = {}): Promise<SavedDesign> {
  const saved = expectOk(
    await saveDesign({
      name,
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3, ...over },
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
  registerDesign(saved);
  return saved;
}

const overhangOf = async (id: DesignId): Promise<OverhangConfig | undefined> =>
  expectOk(await loadDesign(id)).params?.overhang;
const linkOf = (id: string): DesignId | undefined =>
  useLayoutStore.getState().layout.bins.find((b) => b.id === id)?.linkedDesignId;
const open = (layout: Layout): void => useLayoutStore.getState().importLayout(layout, HERE, 'init');
const wantsNow = (): MarginWants => marginWants(useLayoutStore.getState().layout);

/** Makes `edit` on the open layout, as the person does, and lets the designs follow. */
async function after(edit: () => void) {
  const before = wantsNow();
  edit();
  return followMargin(before, wantsNow(), HERE, nameCopy);
}
const update = (id: string, updates: Record<string, unknown>): void => {
  const done = commandBus.dispatch(createCommand('bin.update', { id: binId(id), updates }));
  if (!isOk(done)) throw new Error(`bin ${id} was not updated`);
};
const extend = (id: string, on = true): void => update(id, { extendToMargin: on });
const pad = (left: number): void => {
  const { layout } = useLayoutStore.getState();
  if (!layout.baseplateParams) throw new Error('no baseplate');
  commandBus.dispatch(
    createCommand('layout.setBaseplateParams', {
      params: { ...layout.baseplateParams, paddingLeft: mm(left) },
    })
  );
};

let otherEdits = 0;
/** Stores another layout in the library, with these bins. Null: its data cannot be read. */
function otherLayoutHas(bins: Bin[] | null): void {
  const { library } = useLibraryStore.getState();
  otherEdits += 1;
  useLibraryStore.setState({
    library: {
      ...library,
      entries: [{ id: OTHER, name: 'Other', createdAt: 1, modifiedAt: otherEdits } as never],
    },
  });
  vi.spyOn(storage, 'loadLayoutResult').mockResolvedValue(
    bins === null ? err(storageCorrupted(OTHER, ['damaged'])) : ok(layoutOf(bins))
  );
}

const deleteDb = (name: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error(`could not delete ${name}`));
  });

beforeEach(async () => {
  vi.restoreAllMocks();
  resetAllStores();
  useLibraryStore.setState((state) => ({ library: { ...state.library, entries: [] } }));
  localStorage.clear();
  useHistoryStore.getState().clear();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  closeDesignerDb();
  await deleteDb('gridfinity-designer-v1');
  registerLinkedSlantResolver(() => ({ width: 2, depth: 2, height: 3 }));
});
afterEach(() => registerLinkedSlantResolver(null));

describe('a design that one bin uses', () => {
  it('takes the margin, follows the padding, and gets its overhang back', async () => {
    const tray = await design('Tray', {
      overhang: { left: 0, right: 2, front: 0, back: 0, feet: false },
    });
    open(layoutOf([bin('a', 0, tray.id)]));

    await after(() => extend('a'));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8, right: 0 });
    await after(() => pad(11));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 11, right: 0 });
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0, right: 2 });
    expect(linkOf('a')).toBe(tray.id);
  });

  it('takes the margin when an extended bin links to it', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id, { linkedDesignId: undefined, extendToMargin: true })]));
    await after(() => update('a', { linkedDesignId: tray.id }));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
  });

  it('goes back to no overhang when the design was made for the extended bin', async () => {
    const made = await design('Made', {
      overhang: { enabled: true, left: 8, right: 0, front: 0, back: 0, feet: false },
    });
    open(layoutOf([bin('a', 0, made.id, { extendToMargin: true })]));
    await after(() => extend('a', false));
    expect(await overhangOf(made.id)).toMatchObject({ left: 0, right: 0 });
  });

  it('gets its overhang back when its bin leaves the layout, and takes the margin on Undo', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    await after(() => {
      commandBus.dispatch(createCommand('bin.delete', { id: binId('a') }));
    });
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    await after(() => useHistoryStore.getState().undo());
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
  });

  it('gets its overhang back in a layout where nothing extends', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    open(layoutOf([bin('m', 3, tray.id, { linkedDesignId: undefined })]));
    await after(() => update('m', { linkedDesignId: tray.id }));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
  });

  it('keeps an overhang that was set by hand and already matched the margin', async () => {
    const byHand = { enabled: true, left: 8, right: 0, front: 0, back: 0, feet: false };
    const tray = await design('Tray', { overhang: byHand });
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
  });

  it('keeps an overhang that was set by hand when the design is linked to an extended bin', async () => {
    const byHand = { enabled: true, left: 8, right: 0, front: 0, back: 0, feet: false };
    const tray = await design('Tray', { overhang: byHand });
    open(layoutOf([bin('a', 0, tray.id, { linkedDesignId: undefined, extendToMargin: true })]));
    await after(() => update('a', { linkedDesignId: tray.id }));
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
  });

  it('goes back to no overhang when a new design was linked to the extended bin', async () => {
    open(layoutOf([bin('a', 0, designId('none'), { linkedDesignId: undefined })]));
    await after(() => extend('a'));
    const written = { enabled: true, left: 8, right: 0, front: 0, back: 0, feet: false };
    const made = await design('Made', { overhang: written });
    noteLentMargin(made.id, { written, previous: { left: 0, right: 0, front: 0, back: 0 } });
    await after(() => update('a', { linkedDesignId: made.id }));
    await after(() => extend('a', false));
    expect(await overhangOf(made.id)).toMatchObject({ left: 0 });
  });

  it('gets its overhang back from a margin wider than the designer can set', async () => {
    const written = { enabled: true, left: 60, right: 0, front: 0, back: 0, feet: false };
    const made = await design('Made', { overhang: written });
    noteLentMargin(made.id, { written, previous: { left: 0, right: 0, front: 0, back: 0 } });
    open(layoutOf([bin('a', 0, made.id, { extendToMargin: true })], 60));
    await after(() => extend('a', false));
    expect(await overhangOf(made.id)).toMatchObject({ left: 0 });
  });

  it('keeps an overhang that was set by hand after the margin wrote its own', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    const params = expectOk(await loadDesign(tray.id)).params;
    if (!params) throw new Error('no params');
    const byHand = { left: 0, right: 0, front: 5, back: 0, feet: false };
    expectOk(await saveDesign({ ...tray, params: { ...params, overhang: byHand } }));
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0, front: 5 });
  });
});

describe('a draft taper', () => {
  it('gives the overhang back when the design leans over another wall than the layout reads', async () => {
    const tray = await design('Tray', { extraWallHeightMm: 20 });
    open(layoutOf([bin('a', 0, tray.id)]));
    const marginTaper = { profile: 'draft', bandHeight: 0, enabled: true, angleDeg: 10 };
    await after(() => update('a', { extendToMargin: true, marginTaper }));
    const written = await overhangOf(tray.id);
    expect(written?.left).toBeGreaterThan(8);
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
  });
});

describe('an overhang that the person set to the margin by hand', () => {
  const byHand = { enabled: true, left: 8, right: 0, front: 0, back: 0, feet: false };
  const setOverhang = async (id: DesignId, left: number): Promise<void> => {
    const { params } = expectOk(await loadDesign(id));
    if (!params) throw new Error('no params');
    const next = { ...params, overhang: { ...byHand, left } };
    expectOk(await designerStorage.replaceDesignParams(id, params, next));
  };

  it('stays after the margin of an earlier time, which the person changed', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    await setOverhang(tray.id, 5);
    await after(() => extend('a', false));
    expect(lentMargin(tray.id)).toBeNull();
    await setOverhang(tray.id, 8);
    await after(() => extend('a'));
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
  });

  it('stays for the bins that share it with an extended bin', async () => {
    const tray = await design('Tray', { overhang: byHand });
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    await after(() => extend('a'));
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
  });
});

describe('a draft that changed height after it took the margin', () => {
  it('gets back the overhang that it had, not none', async () => {
    const own = { left: 3, right: 0, front: 0, back: 0 };
    const tray = await design('Tray', { overhang: own });
    open(layoutOf([bin('a', 0, tray.id)]));
    const marginTaper = { profile: 'draft', bandHeight: 0, enabled: true, angleDeg: 10 };
    await after(() => update('a', { extendToMargin: true, marginTaper }));
    const { params } = expectOk(await loadDesign(tray.id));
    if (!params) throw new Error('no params');
    const written = params.overhang?.left ?? 0;
    const taller = { ...params, extraWallHeightMm: 20 };
    expectOk(await designerStorage.replaceDesignParams(tray.id, params, taller));
    expect((await overhangOf(tray.id))?.left).toBeGreaterThan(written);
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 3 });
  });
});

describe('a margin wider than a design can hold', () => {
  it('leaves the overhang of the design, and says so', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    const outcome = await after(() => pad(50));
    expect(outcome.tooWide).toBe(true);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    expect((await after(() => pad(8))).tooWide).toBe(false);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
  });

  it('stays in a design that was made from the bin, until the padding changes', async () => {
    const written = { enabled: true, left: 60, right: 0, front: 0, back: 0, feet: false };
    const made = await design('Made', { overhang: written });
    noteLentMargin(made.id, { written, previous: { left: 0, right: 0, front: 0, back: 0 } });
    const edge = { linkedDesignId: undefined, extendToMargin: true };
    open(layoutOf([bin('a', 0, made.id, edge)], 60));

    const linked = await after(() => update('a', { linkedDesignId: made.id }));
    expect(linked).toEqual({ copied: [], waiting: [], tooWide: false });
    expect(await overhangOf(made.id)).toMatchObject({ left: 60 });

    expect((await after(() => pad(50))).tooWide).toBe(true);
    expect(await overhangOf(made.id)).toMatchObject({ left: 0 });
    expect((await after(() => pad(55))).tooWide).toBe(false);
  });

  describe('that a design already has', () => {
    const NONE = { left: 0, right: 0, front: 0, back: 0 };
    const wideDesign = async (): Promise<SavedDesign> => {
      const written = { ...NONE, enabled: true, left: 60, feet: false };
      const made = await design('Made', { overhang: written });
      noteLentMargin(made.id, { written, previous: NONE });
      return made;
    };
    const edgeBin = (made: SavedDesign): Bin => bin('a', 0, made.id, { extendToMargin: true });

    it('goes with its bin to a copy when a bin that needs none links to the design', async () => {
      const made = await wideDesign();
      open(layoutOf([edgeBin(made), bin('c', 3, made.id, { linkedDesignId: undefined })], 60));

      const outcome = await after(() => update('c', { linkedDesignId: made.id }));

      expect(outcome).toEqual({ copied: ['Made'], waiting: [], tooWide: false });
      expect(linkOf('a')).not.toBe(made.id);
      expect(await overhangOf(linkOf('a') as DesignId)).toMatchObject({ left: 60 });
      expect(linkOf('c')).toBe(made.id);
      expect(await overhangOf(made.id)).toMatchObject({ left: 0 });
    });

    it('uses the same copy when a second bin with that margin comes to need it', async () => {
      const made = await wideDesign();
      const plain = bin('c', 3, made.id, { linkedDesignId: undefined });
      open(layoutOf([edgeBin(made), plain], 60));
      await after(() => update('c', { linkedDesignId: made.id }));
      const copy = linkOf('a') as DesignId;
      const { params } = expectOk(await loadDesign(made.id));
      const wide = expectOk(await loadDesign(copy)).params;
      if (!params || !wide?.overhang) throw new Error('no overhang');
      expectOk(await designerStorage.replaceDesignParams(made.id, params, wide));
      noteLentMargin(made.id, { written: wide.overhang, previous: NONE });

      const second = { ...edgeBin(made), id: binId('b'), y: gridUnits(2) };
      open(layoutOf([{ ...edgeBin(made), linkedDesignId: copy }, second, plain], 60));
      await after(() => update('c', { linkedDesignId: made.id }));

      expect(linkOf('b')).toBe(copy);
      expect(await overhangOf(made.id)).toMatchObject({ left: 0 });
    });

    it.each([
      ['is unlinked', () => update('a', { linkedDesignId: null })],
      [
        'is deleted',
        () => void commandBus.dispatch(createCommand('bin.delete', { id: binId('a') })),
      ],
    ])('leaves the design when its last bin %s', async (_name, leave) => {
      const made = await wideDesign();
      open(layoutOf([edgeBin(made)], 60));
      await after(leave);
      expect(await overhangOf(made.id)).toMatchObject({ left: 0 });
    });

    it('stays for another layout that prints from the design', async () => {
      const made = await wideDesign();
      open(layoutOf([edgeBin(made)], 60));
      otherLayoutHas([]);
      vi.mocked(storage.loadLayoutResult).mockResolvedValue(ok(layoutOf([edgeBin(made)], 60)));

      await after(() => extend('a', false));

      expect(await overhangOf(made.id)).toMatchObject({ left: 60 });
      expect(linkOf('a')).not.toBe(made.id);
      expect(await overhangOf(linkOf('a') as DesignId)).toMatchObject({ left: 0 });
    });
  });
});

describe('a design that other bins use', () => {
  it('stays as it is, and the extended bins share one copy', async () => {
    const tray = await design('Tray');
    open(
      layoutOf([
        bin('a', 0, tray.id, { y: gridUnits(0) }),
        bin('b', 0, tray.id, { y: gridUnits(2) }),
        bin('c', 3, tray.id),
      ])
    );
    const outcome = await after(() => {
      extend('a');
      extend('b');
    });
    expect(outcome.copied).toEqual(['Tray']);
    expect(linkOf('a')).not.toBe(tray.id);
    expect(linkOf('b')).toBe(linkOf('a'));
    expect(linkOf('c')).toBe(tray.id);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    const copy = expectOk(await loadDesign(linkOf('a') as DesignId));
    expect(copy.name).toBe('Tray (drawer edge)');
    expect(copy.params?.overhang).toMatchObject({ left: 8 });
  });

  it('stays as it is for a stashed bin', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('s', 3, tray.id, { layerId: STAGING_ID })]));
    await after(() => extend('a'));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    expect(linkOf('a')).not.toBe(tray.id);
    expect(linkOf('s')).toBe(tray.id);
  });

  it('stays as it is for an extended bin in the stash, when another bin extends on the other side', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8, right: 0 });
    await after(() =>
      open(
        layoutOf([
          bin('a', 0, tray.id, { layerId: STAGING_ID, extendToMargin: true }),
          bin('b', 6, tray.id, { extendToMargin: true }),
        ])
      )
    );
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8, right: 0 });
    expect(linkOf('a')).toBe(tray.id);
    expect(linkOf('b')).not.toBe(tray.id);
    expect(await overhangOf(linkOf('b') as DesignId)).toMatchObject({ left: 0, right: 8 });
  });

  it('keeps the margin while its extended bin is in the stash, and gets its overhang back when the bin is deleted there', async () => {
    const tray = await design('Tray', { overhang: { left: 3, right: 0, front: 0, back: 0 } });
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    const stash = () => {
      const { layout, importLayout } = useLayoutStore.getState();
      const bins = layout.bins.map((one) => ({ ...one, layerId: STAGING_ID }));
      importLayout({ ...layout, bins }, HERE, 'init');
    };
    await after(stash);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
    await after(() => open(layoutOf([])));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 3 });
  });

  it('takes the rest of a knife block to the copy, with the size of the rest', async () => {
    const block = await design('Knives');
    const pair = { pairId: 'pair' };
    open(
      layoutOf([
        bin('a', 0, block.id, { ...pair, pairRole: 'block' }),
        bin('r', 2, block.id, { ...pair, pairRole: 'rest', width: gridUnits(1) }),
        bin('c', 4, block.id),
      ])
    );
    await after(() => extend('a'));
    expect(linkOf('a')).not.toBe(block.id);
    expect(linkOf('r')).toBe(linkOf('a'));
    const rest = useLayoutStore.getState().layout.bins.find((b) => b.id === 'r');
    expect(rest).toMatchObject({ width: 1, depth: 2 });
  });

  it('goes back with one Undo, and the next extend uses the same copy', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    await after(() => extend('a'));
    const copy = linkOf('a');
    await after(() => useHistoryStore.getState().undo());
    expect(linkOf('a')).toBe(tray.id);
    expect(useHistoryStore.getState().past).toHaveLength(0);

    await after(() => extend('a'));
    expect(linkOf('a')).toBe(copy);
    expect(expectOk(await listDesigns())).toHaveLength(2);
  });

  it('uses its copy again after the person renamed it', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    await after(() => extend('a'));
    const copy = expectOk(await loadDesign(linkOf('a') as DesignId));
    await after(() => useHistoryStore.getState().undo());
    expectOk(await saveDesign({ ...copy, name: 'Left tray' }));
    await after(() => extend('a'));
    expect(linkOf('a')).toBe(copy.id);
  });

  it('never moves a bin to the copy of another design with the same name', async () => {
    const [one, two] = [await design('Tray'), await design('Tray')];
    open(
      layoutOf([
        bin('a', 0, one.id, { y: gridUnits(0) }),
        bin('b', 0, two.id, { y: gridUnits(2) }),
        bin('c', 3, one.id, { y: gridUnits(0) }),
        bin('d', 3, two.id, { y: gridUnits(2) }),
      ])
    );
    await after(() => extend('a'));
    await after(() => extend('b'));
    expect(linkOf('b')).not.toBe(two.id);
    expect(linkOf('b')).not.toBe(linkOf('a'));
  });

  it('never moves a bin to an unrelated design that has the same settings', async () => {
    const tray = await design('Tray');
    const other = await design('Other');
    open(
      layoutOf([
        bin('a', 0, tray.id, { y: gridUnits(0) }),
        bin('o', 0, other.id, { y: gridUnits(2) }),
        bin('c', 3, tray.id),
      ])
    );
    await after(() => extend('o'));
    expect(await overhangOf(other.id)).toMatchObject({ left: 8 });
    await after(() => extend('a'));
    expect(linkOf('a')).not.toBe(other.id);
    expect(expectOk(await loadDesign(linkOf('a') as DesignId)).name).toBe('Tray (drawer edge)');
  });

  it('numbers a second copy, also when it is made from the first', async () => {
    const tray = await design('Tray');
    open(
      layoutOf([
        bin('a', 0, tray.id, { y: gridUnits(0) }),
        bin('b', 0, tray.id, { y: gridUnits(2) }),
        bin('c', 3, tray.id),
      ])
    );
    await after(() => {
      extend('a');
      extend('b');
    });
    await after(() => update('b', { x: gridUnits(6) }));
    const names = expectOk(await listDesigns()).map((saved) => saved.name);
    expect(names.sort()).toEqual(['Tray', 'Tray (drawer edge)', 'Tray (drawer edge) 2']);
    expect(linkOf('b')).not.toBe(linkOf('a'));
  });

  it('gets its overhang back when a second bin takes it away from the edge', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id, { linkedDesignId: undefined })]));
    await after(() => extend('a'));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
    await after(() => update('c', { linkedDesignId: tray.id }));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    expect(linkOf('a')).not.toBe(tray.id);
    expect(linkOf('c')).toBe(tray.id);
  });

  it('copies a design that another layout links', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    otherLayoutHas([bin('z', 3, tray.id)]);
    await after(() => extend('a'));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    expect(linkOf('a')).not.toBe(tray.id);
  });

  it('copies a design while another layout cannot be read', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    otherLayoutHas(null);
    await after(() => extend('a'));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    expect(linkOf('a')).not.toBe(tray.id);
  });

  it('keeps the margin for another layout, and the bins here go back to a copy without it', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    otherLayoutHas([bin('z', 0, tray.id, { extendToMargin: true })]);

    const outcome = await after(() => extend('a', false));
    expect(outcome).toMatchObject({ copied: ['Tray'], waiting: [] });
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
    const copy = expectOk(await loadDesign(linkOf('a') as DesignId));
    expect(copy.id).not.toBe(tray.id);
    expect(copy.name).toBe('Tray 2');
    expect(copy.params?.overhang).toMatchObject({ left: 0 });
  });

  it('keeps the margin for another layout when a bin that needs none links to it here', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id, { linkedDesignId: undefined })]));
    await after(() => extend('a'));
    otherLayoutHas([bin('z', 0, tray.id, { extendToMargin: true })]);

    await after(() => update('c', { linkedDesignId: tray.id }));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 8 });
    expect(linkOf('a')).toBe(tray.id);
    expect(linkOf('c')).not.toBe(tray.id);
    expect(await overhangOf(linkOf('c') as DesignId)).toMatchObject({ left: 0 });
  });

  it('goes back to the original when another layout still uses the copy', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    await after(() => extend('a'));
    const copy = linkOf('a') as DesignId;
    otherLayoutHas([bin('z', 0, copy, { extendToMargin: true })]);

    const outcome = await after(() => extend('a', false));
    expect(outcome).toMatchObject({ copied: [], waiting: [] });
    expect(linkOf('a')).toBe(tray.id);
    expect(await overhangOf(copy)).toMatchObject({ left: 8 });
    expect(expectOk(await listDesigns())).toHaveLength(2);
  });

  it('gets its overhang back when another layout links it but does not extend it', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    otherLayoutHas([bin('z', 3, tray.id)]);
    await after(() => extend('a', false));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    expect(linkOf('a')).toBe(tray.id);
  });

  it('copies a design with variants, which would all take the margin', async () => {
    const tray = await design('Tray');
    expectOk(await createVariant(tray.id, 'Variant', {}));
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    expect(linkOf('a')).not.toBe(tray.id);
  });

  it('gives a variant with the margin a plain copy when its bin stops extending, or its original would put the margin back', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    const variant = expectOk(await createVariant(tray.id, 'Variant', {}));
    registerDesign(variant);
    await after(() => update('a', { linkedDesignId: variant.id }));
    // As on another device, which has no notes.
    localStorage.removeItem('gridfinity-design-margins-v1');
    await after(() => extend('a', false));
    expect(await overhangOf(variant.id)).toMatchObject({ left: 8 });
    const copy = expectOk(await loadDesign(linkOf('a') as DesignId));
    expect(copy.id).not.toBe(variant.id);
    expect(copy.variantOf).toBeUndefined();
    expect(copy.params?.overhang).toMatchObject({ left: 0 });
  });

  it('keeps the margin for a variant that was made with it', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    await after(() => extend('a'));
    const variant = expectOk(await createVariant(tray.id, 'Variant', {}));
    await after(() => extend('a', false));
    expect(await overhangOf(variant.id)).toMatchObject({ left: 8 });
    expect(await overhangOf(linkOf('a') as DesignId)).toMatchObject({ left: 0 });
  });
});

describe('with no room for the note of the old overhang', () => {
  beforeEach(() => {
    const { setItem } = Storage.prototype;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key.startsWith('gridfinity-design-margins')) throw new Error('full');
      setItem.call(this, key, value);
    });
  });

  it('leaves the design as it is', async () => {
    const tray = await design('Tray', { overhang: { left: 3, right: 0, front: 0, back: 0 } });
    open(layoutOf([bin('a', 0, tray.id)]));
    const outcome = await after(() => extend('a'));
    expect(outcome.waiting).toEqual([tray.id]);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 3 });
  });

  it('leaves no copy behind', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    const outcome = await after(() => extend('a'));
    expect(outcome).toMatchObject({ copied: [], waiting: [tray.id] });
    expect(linkOf('a')).toBe(tray.id);
    expect(expectOk(await listDesigns())).toHaveLength(1);
  });
});

it('leaves no copy behind when the list of designs has no room for it', async () => {
  const tray = await design('Tray');
  open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
  const { setItem } = Storage.prototype;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key.startsWith('gridfinity-custom-bins')) throw new Error('full');
    setItem.call(this, key, value);
  });
  expect(await after(() => extend('a'))).toMatchObject({ copied: [], waiting: [tray.id] });
  expect(linkOf('a')).toBe(tray.id);
  expect(expectOk(await listDesigns())).toHaveLength(1);
});

describe('while something else changes', () => {
  it('waits for an open design with an edit that is not stored', async () => {
    const tray = await design('Tray');
    useDesignerStore.setState({
      currentDesignId: tray.id,
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 5 },
    });
    open(layoutOf([bin('a', 0, tray.id)]));
    const outcome = await after(() => extend('a'));
    expect(outcome.waiting).toEqual([tray.id]);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
  });

  it('waits to copy an open design with an edit that is not stored', async () => {
    const tray = await design('Tray');
    useDesignerStore.setState({
      currentDesignId: tray.id,
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 5 },
    });
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    const outcome = await after(() => extend('a'));
    expect(outcome.waiting).toEqual([tray.id]);
    expect(linkOf('a')).toBe(tray.id);
    expect(expectOk(await listDesigns())).toHaveLength(1);
  });

  it('leaves no copy of a design that another tab saved meanwhile', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    const save = designerStorage.saveDesign;
    vi.spyOn(designerStorage, 'saveDesign').mockImplementationOnce(async (copy) => {
      const made = await save(copy);
      const params = tray.params ?? DEFAULT_BIN_PARAMS;
      const saved = designerStorage.replaceDesignParams(tray.id, params, { ...params, height: 5 });
      expect(expectOk(await saved)).not.toBeNull();
      return made;
    });
    const outcome = await after(() => extend('a'));
    expect(outcome).toMatchObject({ copied: [], waiting: [tray.id] });
    expect(linkOf('a')).toBe(tray.id);
    expect(expectOk(await listDesigns())).toHaveLength(1);
  });

  it('waits for a design that cannot be read now, and passes one that is gone', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    const read = vi
      .spyOn(designerStorage, 'loadDesign')
      .mockResolvedValueOnce(err(storageUnavailable('indexedDB', new Error('busy'))));
    expect((await after(() => extend('a'))).waiting).toEqual([tray.id]);
    read.mockRestore();
    open(layoutOf([bin('a', 0, designId('gone'))]));
    expect((await after(() => extend('a'))).waiting).toEqual([]);
  });

  it('writes nothing once a change from elsewhere takes the margin away', async () => {
    const tray = await design('Tray');
    const off = layoutOf([bin('a', 0, tray.id)]);
    open(off);
    const { listDesigns: list } = designerStorage;
    vi.spyOn(designerStorage, 'listDesigns').mockImplementationOnce(async () => {
      const listed = await list();
      useLayoutStore.getState().importLayout(off, HERE, 'remote');
      return listed;
    });
    expect((await after(() => extend('a'))).waiting).toEqual([tray.id]);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
  });

  it('writes nothing when a change from elsewhere comes while the write loads', async () => {
    const tray = await design('Tray');
    const off = layoutOf([bin('a', 0, tray.id)]);
    open(off);
    const { replaceDesignParams } = designerStorage;
    vi.spyOn(designerStorage, 'replaceDesignParams').mockImplementationOnce((...args) => {
      useLayoutStore.getState().importLayout(off, HERE, 'remote');
      return replaceDesignParams(...args);
    });
    expect((await after(() => extend('a'))).waiting).toEqual([tray.id]);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
    expect(lentMargin(tray.id)).toBeNull();
  });

  it('moves no bin to a copy that is open with an edit that is not stored', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    await after(() => extend('a'));
    const copy = expectOk(await loadDesign(linkOf('a') as DesignId));
    await after(() => useHistoryStore.getState().undo());
    expect(linkOf('a')).toBe(tray.id);
    useDesignerStore.setState({
      currentDesignId: copy.id,
      params: { ...(copy.params ?? DEFAULT_BIN_PARAMS), height: 5 },
    });
    expect((await after(() => extend('a'))).waiting).toEqual([tray.id]);
    expect(linkOf('a')).toBe(tray.id);
  });

  it('waits while the open editor holds an edit of a design that has the margin already', async () => {
    const tray = await design('Tray', {
      overhang: { enabled: true, left: 8, right: 0, front: 0, back: 0, feet: false },
    });
    useDesignerStore.setState({
      currentDesignId: tray.id,
      params: { ...(tray.params ?? DEFAULT_BIN_PARAMS), overhang: undefined },
    });
    open(layoutOf([bin('a', 0, tray.id)]));
    expect((await after(() => extend('a'))).waiting).toEqual([tray.id]);
  });

  it('makes a new copy when the original has another overhang to give back since the last one', async () => {
    const own = { left: 2, right: 0, front: 0, back: 0 };
    const tray = await design('Tray', { overhang: own });
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    await after(() => extend('a'));
    const first = linkOf('a');
    await after(() => useHistoryStore.getState().undo());
    const { params } = expectOk(await loadDesign(tray.id));
    if (!params) throw new Error('no params');
    const next = { ...params, overhang: { ...own, left: 3 } };
    expectOk(await designerStorage.replaceDesignParams(tray.id, params, next));
    await after(() => extend('a'));
    expect(linkOf('a')).not.toBe(first);
    expect(lentMargin(linkOf('a') as DesignId)?.previous).toMatchObject({ left: 3 });
  });

  it('leaves the note that another tab wrote while a write here fails', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id)]));
    const theirs = {
      written: { left: 9, right: 0, front: 0, back: 0 },
      previous: { left: 1, right: 0, front: 0, back: 0 },
    };
    vi.spyOn(designerStorage, 'replaceDesignParams').mockImplementationOnce(async () => {
      noteLentMargin(tray.id, theirs);
      return ok(null);
    });
    expect((await after(() => extend('a'))).waiting).toEqual([tray.id]);
    expect(lentMargin(tray.id)).toEqual(theirs);
  });

  it('reads the whole library once for all the designs that an edit moves', async () => {
    const designs = [await design('One'), await design('Two'), await design('Three')];
    const bins = designs.map(({ id }, index) =>
      bin(`b${index}`, 0, id, { y: gridUnits(index), depth: gridUnits(1), extendToMargin: true })
    );
    open(layoutOf(bins));
    const list = vi.spyOn(designerStorage, 'listDesigns');
    await after(() => pad(9));
    expect(list).toHaveBeenCalledOnce();
    for (const { id } of designs) expect(await overhangOf(id)).toMatchObject({ left: 9 });
  });

  it('keeps the note of the old overhang when a write cannot be taken back', async () => {
    const tray = await design('Tray', { overhang: { left: 3, right: 0, front: 0, back: 0 } });
    useDesignerStore.setState({ currentDesignId: tray.id, params: tray.params });
    open(layoutOf([bin('a', 0, tray.id)]));
    const { replaceDesignParams } = designerStorage;
    vi.spyOn(designerStorage, 'replaceDesignParams')
      .mockImplementationOnce(async (...args) => {
        const written = await replaceDesignParams(...args);
        useDesignerStore.setState((state) => ({ params: { ...state.params, height: 5 } }));
        return written;
      })
      .mockResolvedValueOnce(err(storageUnavailable('indexedDB', new Error('busy'))));
    expect((await after(() => extend('a'))).waiting).toEqual([tray.id]);
    expect(lentMargin(tray.id)?.previous).toMatchObject({ left: 3 });
  });

  it('writes and copies nothing for a layout that closed', async () => {
    const tray = await design('Tray');
    open(layoutOf([bin('a', 0, tray.id), bin('c', 3, tray.id)]));
    const before = wantsNow();
    extend('a');
    const wanted = wantsNow();
    useLayoutStore.getState().importLayout(layoutOf([]), OTHER, 'init');
    await followMargin(before, wanted, HERE, nameCopy);
    expect(expectOk(await listDesigns())).toHaveLength(1);
    expect(await overhangOf(tray.id)).toMatchObject({ left: 0 });
  });
});
