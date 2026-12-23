// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { MANAGE_ITEM, manageItemData } from '@/agent/contract';
import { err, ok, storageUnavailable } from '@/core/result';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import type { DesignStorePort } from '@/core/storage/designStorePort';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { baseplateDesignId, layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { registerItemManager } from '../adapter';
import type { ItemManager } from '../adapter';
import { applyManageCall, manageData, manageUndoes, prepareManageCall } from './manageCalls';

const t = (key: string, vars?: Readonly<Record<string, string | number>>): string =>
  vars === undefined ? key : `${key} ${JSON.stringify(vars)}`;

const manager = {
  baseplates: () => [
    { id: 'plate', name: 'Magnets' },
    { id: 'thin', name: 'Thin' },
  ],
  baseplateShared: vi.fn<ItemManager['baseplateShared']>(),
  duplicateDesign: vi.fn<ItemManager['duplicateDesign']>(),
  duplicateBaseplate: vi.fn<ItemManager['duplicateBaseplate']>(),
  openDesign: vi.fn<ItemManager['openDesign']>(),
  chooseBaseplate: vi.fn<ItemManager['chooseBaseplate']>(),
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
    manager.baseplateShared.mockResolvedValue(false);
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
    for (const stayed of ['unsaved', 'left'] as const) {
      manager.openDesign.mockResolvedValue(ok(stayed));
      expect(await run({ action: 'open', kind: 'design', id: 'vice' })).toMatchObject({
        outcome: 'refused',
      });
    }
    manager.duplicateDesign.mockResolvedValue(ok({ id: 'vice2', name: 'Vice Grips 5' }));
    const input = { action: 'duplicate', kind: 'design', id: 'vice', name: 'Vice Grips 5' };
    expect(await run(input)).toMatchObject({ id: 'vice2', from: 'Vice Grips', created: true });
    expect(manager.duplicateDesign).toHaveBeenCalledWith('vice', 'Vice Grips 5');
  });

  it('says that a shared baseplate is copied, and refuses a choice that another one passed', async () => {
    manager.baseplateShared.mockResolvedValue(true);
    const input = { action: 'open', kind: 'baseplate', id: 'thin' };
    const card = await prepare(input);
    expect(manageData(card)?.shared).toBe(true);
    expect(manageUndoes(card)).toBe(true);
    manager.chooseBaseplate.mockResolvedValue(ok({ id: 'own', name: 'Thin (Desk)' }));
    expect(await run(input)).toMatchObject({ id: 'own', name: 'Thin (Desk)', layout: 'Desk' });
    manager.chooseBaseplate.mockResolvedValue(ok(null));
    expect(await run(input)).toMatchObject({ outcome: 'refused' });
  });

  it('is unavailable where the app cannot list the items', async () => {
    registerItemManager(null);
    const card = await prepare({ action: 'open', kind: 'baseplate', id: 'thin' });
    expect(card.unavailable).toBe(true);
  });
});
