import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { err, isOk, storageUnavailable } from '@/core/result';
import type { Result } from '@/core/result';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store';
import { STAGING_ID } from '@/core/constants';
import { baseplateDesignId, designId, gridUnits, layoutId, mm } from '@/core/types';
import {
  listDesigns as listPlates,
  loadDesign as loadPlate,
  saveDesign as savePlate,
} from '@/features/baseplate/storage/BaseplateStorage';
import * as registry from '@/features/baseplate/store/baseplateRegistry';
import { loadRegistry, upsertRegistryEntry } from '@/features/baseplate/store/baseplateRegistry';
import { saveDesign, useDesignerStore } from '@/features/bin-designer';
import { trackDesignWrite } from '@/features/bin-designer/hooks/designSaveGate';
import { loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { itemManager } from './itemManager';

function valueOf<T>(result: Result<T, unknown>): T {
  if (!isOk(result)) throw new Error('failed');
  return result.value;
}

async function plate(name: string, paddingLeft = 0, syncWithLayout = true): Promise<string> {
  const params = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(paddingLeft), syncWithLayout };
  const saved = valueOf(await savePlate({ name, params, thumbnail: null }));
  upsertRegistryEntry({ id: saved.id, name, updatedAt: saved.updatedAt });
  return saved.id;
}

const stays = (): boolean => true;

describe('itemManager', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
  });

  it('copies a bin design under the given name, and opens a design by its address', async () => {
    const { id } = valueOf(
      await saveDesign({
        name: 'Vice',
        params: useDesignerStore.getState().params,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    const copy = valueOf(await itemManager.duplicateDesign(id, 'Vice 5'));
    expect(copy?.name).toBe('Vice 5');
    expect(valueOf(await loadDesign(designId(copy?.id ?? ''))).name).toBe('Vice 5');
    // Stands in for the designer page, which reads the design after the address changes.
    const page = (read: () => void): void =>
      window.addEventListener('popstate', () => setTimeout(read, 20), { once: true });
    page(() => window.history.replaceState(null, '', '/designer'));
    expect(valueOf(await itemManager.openDesign(id))).toBe('left');
    const saved = valueOf(await loadDesign(id));
    page(() => useDesignerStore.getState().loadDesign(saved));
    expect(valueOf(await itemManager.openDesign(id))).toBe('open');
    expect(useDesignerStore.getState().currentDesignId).toBe(id);
    expect(window.location.search).toBe(`?id=${id}`);
    window.history.replaceState(null, '', '/');
    expect(isOk(await itemManager.openDesign('gone'))).toBe(false);
    expect(window.location.pathname).toBe('/');
  });

  it('leaves the reader where they went, and keeps an edited bin that is no saved design', async () => {
    const { params } = useDesignerStore.getState();
    const { id } = valueOf(
      await saveDesign({ name: 'Vice', params, thumbnail: null, exportFileNameConfig: null })
    );
    const opening = itemManager.openDesign(id);
    window.history.replaceState(null, '', '/baseplate');
    expect(valueOf(await opening)).toBe('left');
    expect(window.location.pathname).toBe('/baseplate');

    window.history.replaceState(null, '', '/designer');
    useDesignerStore.setState({ currentDesignId: null });
    useDesignerStore.getState().setParam('width', params.width + 1);
    expect(useDesignerStore.getState().history.past.length).toBeGreaterThan(0);
    expect(valueOf(await itemManager.openDesign(id))).toBe('draft');
    expect(await itemManager.settleDesign()).toBe('draft');
    expect(window.location.search).toBe('');
  });

  it('opens a design after the first save of the open one gave that one an id', async () => {
    const { params } = useDesignerStore.getState();
    const saved = valueOf(
      await saveDesign({ name: 'Vice', params, thumbnail: null, exportFileNameConfig: null })
    );
    window.history.replaceState(null, '', '/designer');
    const firstSave = new Promise<boolean>((resolve) => {
      setTimeout(() => {
        useDesignerStore.getState().setCurrentDesignId('own');
        window.history.replaceState(null, '', '/designer?id=own');
        resolve(true);
      }, 20);
    });
    trackDesignWrite(firstSave);
    window.addEventListener('popstate', () => useDesignerStore.getState().loadDesign(saved), {
      once: true,
    });
    expect(valueOf(await itemManager.openDesign(saved.id))).toBe('open');
  });

  it('does not say that a design is open once the reader left the designer', async () => {
    const { params } = useDesignerStore.getState();
    const saved = valueOf(
      await saveDesign({ name: 'Vice', params, thumbnail: null, exportFileNameConfig: null })
    );
    window.addEventListener(
      'popstate',
      () => {
        useDesignerStore.getState().loadDesign(saved);
        window.history.replaceState(null, '', '/');
      },
      { once: true }
    );
    expect(valueOf(await itemManager.openDesign(saved.id))).toBe('left');
  });

  it('copies the live settings of the baseplate in use, which storage may lack', async () => {
    const id = await plate('Magnets');
    const { layout } = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...layout,
        activeBaseplateId: baseplateDesignId(id),
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(7) },
      },
    });
    const copy = valueOf(await itemManager.duplicateBaseplate(id, 'Magnets 2'));
    const stored = valueOf(await loadPlate(baseplateDesignId(copy?.id ?? '')));
    expect(stored).toMatchObject({ name: 'Magnets 2', params: { paddingLeft: 7 } });
    expect(loadRegistry().map(({ name }) => name)).toContain('Magnets 2');
  });

  it('gives the open layout a baseplate, and null once the reader opened another layout', async () => {
    const id = await plate('Thin', 3);
    expect(
      valueOf(await itemManager.chooseBaseplate(id, createCqrsMutations(commandBus), stays))
    ).toEqual({ id, name: 'Thin' });
    expect(useLayoutStore.getState().layout).toMatchObject({
      activeBaseplateId: id,
      baseplateParams: { paddingLeft: 3 },
    });
    const other = await plate('Other');
    const choosing = itemManager.chooseBaseplate(other, createCqrsMutations(commandBus), stays);
    useLayoutStore.setState({ activeLayoutId: layoutId('garage'), layout: createTestLayout() });
    expect(valueOf(await choosing)).toBeNull();
    expect(useLayoutStore.getState().layout.activeBaseplateId ?? null).toBeNull();
  });

  it('keeps no copy of a baseplate that the library cannot list', async () => {
    const id = await plate('Thin');
    const before = valueOf(await listPlates()).length;
    const listed = loadRegistry();
    vi.spyOn(registry, 'upsertRegistryEntry').mockReturnValueOnce(
      err(storageUnavailable('localStorage'))
    );
    expect(isOk(await itemManager.duplicateBaseplate(id, 'Two'))).toBe(false);
    expect(valueOf(await listPlates())).toHaveLength(before);
    expect(loadRegistry()).toEqual(listed);
  });

  it('writes no baseplate once the caller says that the layout moved on', async () => {
    const id = await plate('Thin', 3);
    const { layout } = useLayoutStore.getState();
    const mutations = createCqrsMutations(commandBus);
    expect(valueOf(await itemManager.chooseBaseplate(id, mutations, () => false))).toBeNull();
    expect(useLayoutStore.getState().layout).toBe(layout);
  });

  it('saves the last edit of the plate on screen before the layout takes another', async () => {
    const [own, next] = [await plate('Own'), await plate('Next', 3)];
    window.history.replaceState(null, '', '/baseplate');
    const { layout } = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...layout,
        activeBaseplateId: baseplateDesignId(own),
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(9) },
      },
    });
    const mutations = createCqrsMutations(commandBus);
    expect(valueOf(await itemManager.chooseBaseplate(next, mutations, stays))).toMatchObject({
      name: 'Next',
    });
    expect(valueOf(await loadPlate(baseplateDesignId(own))).params.paddingLeft).toBe(9);
  });

  it('opens and copies no design after Stop', async () => {
    const { params } = useDesignerStore.getState();
    const { id } = valueOf(
      await saveDesign({ name: 'Vice', params, thumbnail: null, exportFileNameConfig: null })
    );
    const stopped = AbortSignal.abort();
    expect(valueOf(await itemManager.openDesign(id, stopped))).toBe('stopped');
    expect(window.location.pathname).toBe('/');
    expect(valueOf(await itemManager.duplicateDesign(id, 'Two', stopped))).toBeNull();
  });

  it('counts the bins that a baseplate moves to the stash, as its choice does', async () => {
    const layout = createTestLayout();
    const [layer] = layout.layers;
    const [category] = layout.categories;
    const drawer = {
      ...layout.drawer,
      width: gridUnits(6),
      depth: gridUnits(4),
      gridShiftX: mm(10),
    };
    const corner = (x: number, y: number) => ({ x: mm(x), y: mm(y), bulge: 0 });
    const outline = [
      corner(0, 0),
      corner(252, 0),
      corner(252, 126),
      corner(168, 126),
      corner(168, 168),
      corner(0, 168),
    ];
    const bin = createTestBin({
      layerId: layer.id,
      category: category.id,
      x: gridUnits(3),
      y: gridUnits(3),
      width: gridUnits(1),
      depth: gridUnits(1),
    });
    useLayoutStore.setState({
      layout: { ...layout, drawer: { ...drawer, outline: { vertices: outline } }, bins: [bin] },
    });
    // A plate apart from its layout ignores the grid shift, which puts this bin past the notch.
    const apart = await plate('Apart', 0, false);
    expect(await itemManager.baseplateUse(apart)).toEqual({ shared: false, stashed: 0 });
    const synced = await plate('Synced');
    const use = await itemManager.baseplateUse(synced);
    await itemManager.chooseBaseplate(synced, createCqrsMutations(commandBus), stays);
    const stashed = useLayoutStore.getState().layout.bins.filter((b) => b.layerId === STAGING_ID);
    expect(stashed).toHaveLength(1);
    expect(use).toEqual({ shared: false, stashed: 1 });
    expect(await itemManager.baseplateUse('gone')).toBeNull();
  });
});
