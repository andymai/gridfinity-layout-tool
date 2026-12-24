import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { err, isErr, storageUnavailable } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { listDesigns, saveDesign } from '@/features/baseplate/storage/BaseplateStorage';
import * as registry from '@/features/baseplate/store/baseplateRegistry';
import { createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import * as users from './designUsers';
import { selectBaseplate } from './selectBaseplate';

describe('selectBaseplate', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    useLayoutStore.setState({ activeLayoutId: layoutId('desk'), layout: createTestLayout() });
  });

  it('links no copy that the baseplate library cannot list, and keeps none of it', async () => {
    const params = DEFAULT_BASEPLATE_PARAMS;
    const { id } = expectOk(await saveDesign({ name: 'Thin', params, thumbnail: null }));
    const before = expectOk(await listDesigns()).length;
    vi.spyOn(users, 'findDesignUsers').mockResolvedValue([
      { id: layoutId('garage'), name: 'Garage', createdAt: 1 },
    ]);
    vi.spyOn(registry, 'upsertRegistryEntry').mockReturnValue(
      err(storageUnavailable('localStorage'))
    );
    const setActiveBaseplate = vi.fn();
    expect(isErr(await selectBaseplate(id, { setActiveBaseplate }))).toBe(true);
    expect(setActiveBaseplate).not.toHaveBeenCalled();
    expect(expectOk(await listDesigns())).toHaveLength(before);
  });
});
