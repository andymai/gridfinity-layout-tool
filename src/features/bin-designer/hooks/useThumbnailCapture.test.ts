import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { isOk } from '@/core/result';
import { designId } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { saveDesign } from '../storage/DesignerStorage';
import { useDesignerStore } from '../store';
import { loadRegistry, registryParamsEntry, upsertRegistryEntry } from '../store/customBinRegistry';
import type { BinParams } from '../types';
import { useThumbnailCapture } from './useThumbnailCapture';

vi.mock('../utils/thumbnail', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  captureThumbnailAtPreset: () => 'data:image/webp;base64,FAKE',
}));

const params: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
  base: { ...DEFAULT_BIN_PARAMS.base, halfSockets: true },
};

describe('useThumbnailCapture', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
  });

  // Linked layout bins take their shape from the registry entry, so an entry
  // that loses its mask turns each of them into a rectangle.
  it('keeps the whole registry entry when it captures a custom shape', async () => {
    const saved = await saveDesign({
      id: designId('d1'),
      name: 'L bin',
      params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(saved)) throw new Error('not saved');
    const entry = registryParamsEntry(saved.value);
    if (entry === null) throw new Error('no entry');
    upsertRegistryEntry(entry);
    useDesignerStore.setState((s) => ({
      params,
      itemKind: 'bin',
      designName: 'L bin',
      currentDesignId: designId('d1'),
      needsThumbnailUpdate: true,
      generation: { ...s.generation, status: 'generating' },
    }));

    renderHook(() => useThumbnailCapture());
    act(() =>
      useDesignerStore.setState((s) => ({ generation: { ...s.generation, status: 'complete' } }))
    );
    await waitFor(() => expect(useDesignerStore.getState().needsThumbnailUpdate).toBe(false));

    expect(loadRegistry()).toEqual([{ ...entry, updatedAt: expect.any(String) }]);
  });
});
