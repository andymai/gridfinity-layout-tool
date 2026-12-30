import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { MANAGE_ITEM } from '@/agent/contract';
import { err, ok, storageCorrupted, storageUnavailable } from '@/core/result';
import * as storage from '@/core/storage';
import { useLibraryStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { changeOwnerOf, registerItemManager } from '@/features/ask-ai/adapter';
import type { ItemManager } from '@/features/ask-ai/adapter';
import { applyDeleteCall, prepareDeleteCall } from '@/features/ask-ai/utils/deleteCalls';
import type * as EventsErrors from '@/shared/analytics/posthog/eventsErrors';
import { resetAllStores } from '@/test/testUtils';

const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', async (importOriginal) => ({
  ...(await importOriginal<typeof EventsErrors>()),
  captureException: captured,
}));

const manager = {
  heldDesign: () => null,
  deletableDesigns: vi.fn<ItemManager['deletableDesigns']>(),
  deleteDesign: vi.fn<ItemManager['deleteDesign']>(),
};

const design = (id: string, name: string) => ({ id, name, modified: 1, variantOf: null });

const card = (more?: readonly object[]): Promise<PreparedCall> =>
  prepareDeleteCall(
    {
      id: 'toolu_d',
      name: MANAGE_ITEM,
      input: { action: 'delete', kind: 'design', id: 'vice', ...(more ? { more } : {}) },
    },
    (key) => key
  );

describe('reports of a delete that fails', () => {
  const error = new Error('broken');
  const prepareReport = { source: 'ask_ai_prepare_change', tool: 'delete' };
  const applyReport = { source: 'ask_ai_apply_change', tool: 'delete' };

  beforeEach(() => {
    resetAllStores();
    captured.mockReset();
    manager.deletableDesigns
      .mockReset()
      .mockResolvedValue(ok([design('vice', 'Vice'), design('clamp', 'Clamp')]));
    manager.deleteDesign.mockReset();
    registerItemManager(() => Promise.resolve(manager as unknown as ItemManager));
    const { library } = useLibraryStore.getState();
    useLibraryStore.setState({ library: { ...library, entries: [] } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    registerItemManager(null);
  });

  it('reports a read that throws for the card', async () => {
    manager.deletableDesigns.mockRejectedValue(error);
    expect(await card()).toMatchObject({ unavailable: true });
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, prepareReport);
  });

  it('reports a list of designs that does not load, with its cause', async () => {
    manager.deletableDesigns.mockResolvedValue(err(storageUnavailable('indexedDB', error)));
    expect(await card()).toMatchObject({ unavailable: true });
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, prepareReport);
  });

  it('reports a damaged layout by its code, without its id', async () => {
    const { library } = useLibraryStore.getState();
    const entry = { id: layoutId('desk'), name: 'Desk' } as (typeof library.entries)[number];
    useLibraryStore.setState({ library: { ...library, entries: [entry] } });
    vi.spyOn(storage, 'loadLayoutResult').mockResolvedValue(err(storageCorrupted('layout-desk')));
    expect(await card()).toMatchObject({ unavailable: true });
    expect(captured).toHaveBeenCalledExactlyOnceWith(new Error('STORAGE_CORRUPTED'), prepareReport);
  });

  it('reports a read that throws at Apply', async () => {
    const call = await card();
    manager.deletableDesigns.mockRejectedValue(error);
    expect(await applyDeleteCall(call)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('could not read'),
    });
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, applyReport);
  });

  it('reports a read that throws between two deletes', async () => {
    const call = await card([{ kind: 'design', id: 'clamp' }]);
    manager.deleteDesign.mockImplementationOnce(() => {
      manager.deletableDesigns.mockRejectedValue(error);
      return Promise.resolve(ok(() => Promise.resolve(ok(undefined))));
    });
    expect(await applyDeleteCall(call)).toMatchObject({
      outcome: 'applied',
      kept: [{ kind: 'design', name: 'Clamp' }],
    });
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, applyReport);
  });

  it('reports a delete that throws', async () => {
    const call = await card();
    manager.deleteDesign.mockRejectedValue(error);
    expect(await applyDeleteCall(call)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('could not delete'),
    });
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, applyReport);
  });

  it('reports an Undo that throws, and keeps the Undo', async () => {
    const call = await card();
    manager.deleteDesign.mockResolvedValue(ok(() => Promise.reject(error)));
    expect(await applyDeleteCall(call)).toMatchObject({ outcome: 'applied' });
    expect(captured).not.toHaveBeenCalled();
    const owner = changeOwnerOf('delete');
    expect(await owner?.undo(call.id)).toBe(false);
    expect(owner?.canUndo(call.id)).toBe(true);
    expect(captured).toHaveBeenCalledExactlyOnceWith(error, applyReport);
  });
});
