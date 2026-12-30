// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { MANAGE_ITEM, formatManageItem, manageItemData } from '@/agent/contract';
import { err, ok, storageNotSaved, storageUnavailable } from '@/core/result';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import type { DesignStorePort } from '@/core/storage/designStorePort';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { baseplateDesignId, layoutId } from '@/core/types';
import type * as EventsErrors from '@/shared/analytics/posthog/eventsErrors';
import { PREVIEW_KEPT, previewEdited } from '@/shared/utils/previewEdits';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { registerItemManager } from '../adapter';
import type { ItemManager } from '../adapter';
import { applyManageCall, manageData, manageUndoes, prepareManageCall } from './manageCalls';

const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', async (importOriginal) => ({
  ...(await importOriginal<typeof EventsErrors>()),
  captureException: captured,
}));

const t = (key: string, vars?: Readonly<Record<string, string | number>>): string =>
  vars === undefined ? key : `${key} ${JSON.stringify(vars)}`;

const manager = {
  baseplates: () => [
    { id: 'plate', name: 'Magnets' },
    { id: 'thin', name: 'Thin' },
  ],
  baseplateUse: vi.fn<ItemManager['baseplateUse']>(),
  settleDesign: vi.fn<ItemManager['settleDesign']>(),
  duplicateDesign: vi.fn<ItemManager['duplicateDesign']>(),
  duplicateBaseplate: vi.fn<ItemManager['duplicateBaseplate']>(),
  openDesign: vi.fn<ItemManager['openDesign']>(),
  chooseBaseplate: vi.fn<ItemManager['chooseBaseplate']>(),
  heldDesign: () => null,
  deletableDesigns: vi.fn<ItemManager['deletableDesigns']>(),
  deleteDesign: vi.fn<ItemManager['deleteDesign']>(),
} satisfies ItemManager;

const layouts = {
  switchLayout: vi.fn(),
  createNewLayout: vi.fn(),
  duplicateLayout: vi.fn(),
  saveCurrentLayout: vi.fn(),
};
const showLayouts = vi.fn(() => Promise.resolve());
const actions = { layouts, showLayouts, mutations: { setActiveBaseplate: vi.fn() } };

const prepare = (input: unknown): Promise<PreparedCall> =>
  prepareManageCall({ id: 'toolu_1', name: MANAGE_ITEM, input }, t);

async function run(input: unknown, between?: () => void, signal?: AbortSignal): Promise<unknown> {
  const card = await prepare(input);
  expect(card.settled).toBeUndefined();
  between?.();
  const data = await applyManageCall(card, actions, signal);
  expect(manageItemData.safeParse(data).success).toBe(true);
  return data;
}

const entries = (...names: readonly string[]): void => {
  const { library } = useLibraryStore.getState();
  useLibraryStore.setState({
    library: {
      ...library,
      activeLayoutId: layoutId('desk'),
      entries: names.map((name) => ({
        id: layoutId(name.toLowerCase()),
        name,
        createdAt: 1,
        modifiedAt: 2,
        preview: library.entries[0]?.preview,
      })),
    },
  });
};

describe('manage_item calls', () => {
  beforeEach(() => {
    resetAllStores();
    vi.resetAllMocks();
    showLayouts.mockResolvedValue(undefined);
    manager.baseplateUse.mockResolvedValue({ shared: false, stashed: 0 });
    manager.settleDesign.mockResolvedValue('settled');
    layouts.saveCurrentLayout.mockResolvedValue(ok(undefined));
    window.history.replaceState(null, '', '/');
    registerItemManager(() => Promise.resolve(manager));
    registerDesignStorePort({
      listDesignSummaries: () => Promise.resolve(ok([{ id: 'vice', name: 'Vice Grips' }])),
    } as unknown as DesignStorePort);
    entries('Desk', 'Garage');
    useLayoutStore.setState({
      activeLayoutId: layoutId('desk'),
      layout: {
        ...createTestLayout(),
        name: 'Desk',
        activeBaseplateId: baseplateDesignId('plate'),
      },
    });
  });

  afterEach(() => {
    registerItemManager(null);
    resetDesignStorePort();
    window.history.replaceState(null, '', '/');
  });

  it('saves the open layout before it copies it, with the name on the card', async () => {
    const order: string[] = [];
    layouts.saveCurrentLayout.mockImplementation(() => {
      order.push('save');
      return Promise.resolve(ok(undefined));
    });
    layouts.duplicateLayout.mockImplementation(() => {
      order.push('copy');
      return Promise.resolve(ok('desk2'));
    });
    const input = { action: 'duplicate', kind: 'layout', id: 'desk' };
    const shown = manageData(await prepare(input))?.newName;
    expect(await run(input)).toMatchObject({
      outcome: 'applied',
      id: 'desk2',
      name: shown,
      from: 'Desk',
      created: true,
    });
    expect(order).toEqual(['save', 'copy']);
    expect(layouts.duplicateLayout).toHaveBeenCalledWith('desk', shown);
  });

  it('makes no copy after a Stop during the save of the open layout', async () => {
    const stop = new AbortController();
    layouts.saveCurrentLayout.mockImplementation(() => {
      stop.abort();
      return Promise.resolve(ok(undefined));
    });
    const input = { action: 'duplicate', kind: 'layout', id: 'desk' };
    expect(await run(input, undefined, stop.signal)).toMatchObject({ outcome: 'refused' });
    expect(layouts.duplicateLayout).not.toHaveBeenCalled();
  });

  it('makes no copy of an open layout whose edits do not save', async () => {
    layouts.saveCurrentLayout.mockResolvedValue(err(storageUnavailable('indexedDB')));
    expect(await run({ action: 'duplicate', kind: 'layout', id: 'desk' })).toMatchObject({
      outcome: 'refused',
    });
    expect(layouts.duplicateLayout).not.toHaveBeenCalled();
  });

  it('starts no layout while the edits to the open one do not save', async () => {
    layouts.saveCurrentLayout.mockResolvedValue(err(storageUnavailable('indexedDB')));
    expect(await run({ action: 'new', kind: 'layout' })).toMatchObject({ outcome: 'refused' });
    expect(layouts.createNewLayout).not.toHaveBeenCalled();
  });

  it('puts the layout editor on screen before it opens a layout from another tool', async () => {
    window.history.replaceState(null, '', '/designer');
    layouts.switchLayout.mockImplementation(() => {
      expect(showLayouts).toHaveBeenCalledOnce();
      return Promise.resolve(ok(undefined));
    });
    expect(await run({ action: 'open', kind: 'layout', id: 'garage' })).toMatchObject({
      outcome: 'applied',
      name: 'Garage',
    });
    expect(layouts.switchLayout).toHaveBeenCalledWith('garage');
  });

  it('only shows the editor for the layout that the app holds already', async () => {
    window.history.replaceState(null, '', '/designer');
    await run({ action: 'open', kind: 'layout', id: 'desk' });
    expect(showLayouts).toHaveBeenCalledOnce();
    expect(layouts.switchLayout).not.toHaveBeenCalled();
  });

  it('names the layout that a creation gave, not the one that it asked for', async () => {
    layouts.createNewLayout.mockImplementation(() => {
      entries('Desk', 'Garage', 'Shed');
      return Promise.resolve(ok('shed'));
    });
    expect(await run({ action: 'new', kind: 'layout', name: 'Junk' })).toMatchObject({
      id: 'shed',
      name: 'Shed',
      created: true,
    });
  });

  it('refuses when the item or the open layout changed after the card', async () => {
    const renamed = (): void => entries('Desk', 'Garage');
    expect(
      await run({ action: 'open', kind: 'layout', id: 'garage' }, () => {
        renamed();
        const { library } = useLibraryStore.getState();
        useLibraryStore.setState({
          library: {
            ...library,
            entries: library.entries.map((one) => ({ ...one, name: `${one.name} 2` })),
          },
        });
      })
    ).toMatchObject({ outcome: 'refused', reason: expect.stringContaining('changed') });
    expect(
      await run({ action: 'open', kind: 'baseplate', id: 'thin' }, () => {
        useLayoutStore.setState({ activeLayoutId: layoutId('garage') });
      })
    ).toMatchObject({ outcome: 'refused' });
    expect(
      await run({ action: 'open', kind: 'baseplate', id: 'thin' }, () => {
        const { layout } = useLayoutStore.getState();
        useLayoutStore.setState({
          layout: { ...layout, activeBaseplateId: baseplateDesignId('other') },
        });
      })
    ).toMatchObject({ outcome: 'refused' });
    expect(layouts.switchLayout).not.toHaveBeenCalled();
    expect(manager.chooseBaseplate).not.toHaveBeenCalled();
  });

  it('does nothing after Stop', async () => {
    const input = { action: 'open', kind: 'design', id: 'vice' };
    expect(await run(input, undefined, AbortSignal.abort())).toMatchObject({ outcome: 'refused' });
    expect(manager.openDesign).not.toHaveBeenCalled();
  });

  it('opens and copies a saved design, and keeps an open one whose edits do not save', async () => {
    manager.openDesign.mockResolvedValue(ok('open'));
    expect(await run({ action: 'open', kind: 'design', id: 'vice' })).toMatchObject({
      outcome: 'applied',
      name: 'Vice Grips',
    });
    for (const stayed of ['unsaved', 'draft', 'left', 'stopped'] as const) {
      manager.openDesign.mockResolvedValue(ok(stayed));
      expect(await run({ action: 'open', kind: 'design', id: 'vice' })).toMatchObject({
        outcome: 'refused',
      });
    }
    manager.duplicateDesign.mockResolvedValue(ok({ id: 'vice2', name: 'Vice Grips 5' }));
    const input = { action: 'duplicate', kind: 'design', id: 'vice', name: 'Vice Grips 5' };
    expect(await run(input)).toMatchObject({ id: 'vice2', from: 'Vice Grips', created: true });
    expect(manager.duplicateDesign).toHaveBeenCalledWith('vice', 'Vice Grips 5', undefined);
  });

  it('says that a design of another kind is not a bin', async () => {
    registerDesignStorePort({
      listDesignSummaries: () =>
        Promise.resolve(ok([{ id: 'rack', name: 'Pliers', kind: 'tool-rack' }])),
    } as unknown as DesignStorePort);
    manager.openDesign.mockResolvedValue(ok('open'));
    const data = await run({ action: 'open', kind: 'design', id: 'rack' });
    expect(data).toMatchObject({ outcome: 'applied', notBin: true });
    const text = formatManageItem(manageItemData.parse(data));
    expect(text).toContain('opened the saved design "Pliers"');
    expect(text).toContain('not a bin');
    expect(text).not.toContain('propose_design_changes changes it');
  });

  it('says that a shared baseplate is copied, and refuses a choice that another one passed', async () => {
    manager.baseplateUse.mockResolvedValue({ shared: true, stashed: 2 });
    const input = { action: 'open', kind: 'baseplate', id: 'thin' };
    const card = await prepare(input);
    expect(manageData(card)?.shared).toBe(true);
    expect(manageUndoes(card)).toBe(true);
    manager.chooseBaseplate.mockResolvedValue(ok({ id: 'own', name: 'Thin (Desk)' }));
    expect(await run(input)).toMatchObject({
      id: 'own',
      name: 'Thin (Desk)',
      layout: 'Desk',
      stashed: 2,
    });
    manager.chooseBaseplate.mockResolvedValue(ok(null));
    expect(await run(input)).toMatchObject({ outcome: 'refused' });
  });

  it('lets the write see an edit or a stop that came after the card was checked', async () => {
    const input = { action: 'open', kind: 'baseplate', id: 'thin' };
    const stop = new AbortController();
    const seen: boolean[] = [];
    manager.chooseBaseplate.mockImplementation((_id, _mutations, stays) => {
      seen.push(stays());
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({ layout: { ...layout, bins: [] } });
      seen.push(stays());
      return Promise.resolve(ok(null));
    });
    expect(await run(input)).toMatchObject({ outcome: 'refused' });
    expect(seen).toEqual([true, false]);
    manager.chooseBaseplate.mockImplementation((_id, _mutations, stays) => {
      stop.abort();
      return Promise.resolve(ok(stays() ? { id: 'thin', name: 'Thin' } : null));
    });
    expect(await run(input, undefined, stop.signal)).toMatchObject({
      reason: expect.stringContaining('stopped'),
    });
    manager.chooseBaseplate.mockResolvedValue(ok('unsaved'));
    expect(await run(input)).toMatchObject({ reason: expect.stringContaining('did not save') });
  });

  it('stays in the designer while the open design does not save, or after Stop', async () => {
    window.history.replaceState(null, '', '/designer');
    const input = { action: 'open', kind: 'layout', id: 'garage' };
    for (const kept of ['unsaved', 'draft'] as const) {
      manager.settleDesign.mockResolvedValue(kept);
      expect(await run(input)).toMatchObject({ outcome: 'refused' });
    }
    manager.settleDesign.mockImplementation(() => {
      window.history.replaceState(null, '', '/baseplate');
      return Promise.resolve('settled');
    });
    expect(await run(input)).toMatchObject({ outcome: 'refused' });
    window.history.replaceState(null, '', '/designer');
    expect(showLayouts).not.toHaveBeenCalled();
    manager.settleDesign.mockResolvedValue('settled');
    const stop = new AbortController();
    showLayouts.mockImplementation(() => {
      stop.abort();
      return Promise.resolve();
    });
    expect(await run(input, undefined, stop.signal)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('stopped'),
    });
    expect(layouts.switchLayout).not.toHaveBeenCalled();
  });

  it('closes only the unsaved plan that was open when the card showed', async () => {
    const openPlan = (name: string): void => {
      const layout = { ...createTestLayout(), name };
      useSharedPreviewStore
        .getState()
        .setSharedLayoutPreview(
          layout,
          name,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          'plan'
        );
      useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout });
    };
    layouts.createNewLayout.mockResolvedValue(ok('made'));
    const input = { action: 'new', kind: 'layout' };
    openPlan('Plan A');
    expect(await run(input, () => openPlan('Plan B'))).toMatchObject({ outcome: 'refused' });
    expect(layouts.createNewLayout).not.toHaveBeenCalled();
    expect(await run(input)).toMatchObject({ outcome: 'applied' });
  });

  it('asks no second time about the edits that the card said are lost', async () => {
    const layout = createTestLayout();
    useSharedPreviewStore.getState().setSharedLayoutPreview(layout, 'Bench');
    useLayoutStore.setState({
      activeLayoutId: SHARED_PREVIEW_ID,
      layout: { ...layout, bins: [createTestBin()] },
    });
    expect(previewEdited()).toBe(true);
    const edited: boolean[] = [];
    layouts.switchLayout.mockImplementation(() => {
      edited.push(previewEdited());
      return Promise.resolve(ok(undefined));
    });
    expect(await run({ action: 'open', kind: 'layout', id: 'garage' })).toMatchObject({
      outcome: 'applied',
    });
    expect(edited).toEqual([false]);

    layouts.switchLayout.mockResolvedValue(err(storageNotSaved()));
    await run({ action: 'open', kind: 'layout', id: 'garage' });
    // The preview is still open, so its edits count again.
    expect(previewEdited()).toBe(true);
  });

  it('still asks about an edit made while the layout editor comes on screen', async () => {
    const layout = createTestLayout();
    useSharedPreviewStore.getState().setSharedLayoutPreview(layout, 'Bench');
    const edit = (): void =>
      useLayoutStore.setState((state) => ({
        layout: { ...state.layout, bins: [...state.layout.bins, createTestBin()] },
      }));
    useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout });
    edit();
    window.history.replaceState(null, '', '/baseplate');
    showLayouts.mockImplementationOnce(() => {
      edit();
      return Promise.resolve();
    });
    const edited: boolean[] = [];
    layouts.switchLayout.mockImplementation(() => {
      edited.push(previewEdited());
      return Promise.resolve(ok(undefined));
    });
    await run({ action: 'open', kind: 'layout', id: 'garage' });
    expect(edited).toEqual([true]);
  });

  it('says why the open layout stayed, and whether a new one was made', async () => {
    layouts.switchLayout.mockResolvedValue(err(PREVIEW_KEPT));
    expect(await run({ action: 'open', kind: 'layout', id: 'garage' })).toEqual({
      outcome: 'refused',
      reason: expect.stringMatching(/kept the open layout.*Nothing was made or opened/),
    });

    const input = { action: 'new', kind: 'layout', name: 'Bench' };
    layouts.createNewLayout.mockResolvedValue(err(PREVIEW_KEPT));
    expect(await run(input)).toMatchObject({
      reason: expect.stringContaining('Nothing was made or opened'),
    });
    layouts.createNewLayout.mockImplementation(() => {
      entries('Desk', 'Garage', 'Bench');
      return Promise.resolve(err(PREVIEW_KEPT));
    });
    expect(await run(input)).toEqual({
      outcome: 'refused',
      reason: expect.stringMatching(/made the new layout.*Do not make it again/),
    });
  });

  it('refuses a baseplate that now moves other bins, or whose layout closed meanwhile', async () => {
    const input = { action: 'open', kind: 'baseplate', id: 'thin' };
    expect(
      await run(input, () => manager.baseplateUse.mockResolvedValue({ shared: false, stashed: 1 }))
    ).toMatchObject({ outcome: 'refused' });
    manager.baseplateUse.mockResolvedValue({ shared: false, stashed: 0 });
    const card = await prepare(input);
    let loads = 0;
    registerItemManager(() => {
      loads += 1;
      if (loads === 3) useLayoutStore.setState({ activeLayoutId: layoutId('garage') });
      return Promise.resolve(manager);
    });
    expect(await applyManageCall(card, actions)).toMatchObject({ outcome: 'refused' });
    expect(loads).toBe(3);
    expect(manager.chooseBaseplate).not.toHaveBeenCalled();
  });

  it('is unavailable where the app cannot list the items', async () => {
    registerItemManager(null);
    const card = await prepare({ action: 'open', kind: 'baseplate', id: 'thin' });
    expect(card.unavailable).toBe(true);
    expect(captured).not.toHaveBeenCalled();
  });

  it.each([
    ['throws', (error: Error) => Promise.reject(error)],
    [
      'gives an error',
      (error: Error) => Promise.resolve(err(storageUnavailable('indexedDB', error))),
    ],
  ])('reports a read that %s, at the card and at Apply', async (_name, listDesignSummaries) => {
    const error = new Error('broken');
    const input = { action: 'open', kind: 'design', id: 'vice' };
    const card = await prepare(input);
    registerDesignStorePort({
      listDesignSummaries: () => listDesignSummaries(error),
    } as unknown as DesignStorePort);
    expect(await prepare(input)).toMatchObject({ unavailable: true });
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, {
      source: 'ask_ai_prepare_change',
      tool: 'items',
    });
    captured.mockClear();
    expect(await applyManageCall(card, actions)).toMatchObject({ outcome: 'refused' });
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, {
      source: 'ask_ai_apply_change',
      tool: 'items',
    });
  });
});
