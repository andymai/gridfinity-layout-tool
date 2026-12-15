// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { STAGING_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { binId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { DesignId } from '@/core/types';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb, saveDesign } from '@/features/bin-designer/storage/DesignerStorage';
import {
  registryEdgeFields,
  upsertRegistryEntry,
} from '@/features/bin-designer/store/customBinRegistry';
import { useTrayDesigns } from './useTrayDesigns';

const LAYER = layerId('layer1');

async function resetDesignerDb(): Promise<void> {
  closeDesignerDb();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(new Error(req.error?.message ?? 'delete failed'));
  });
}

/** Saves one after another, a few ms apart, so each has its own last-edit time. */
async function saveBin(name: string, width: number, depth: number): Promise<DesignId> {
  await new Promise((resolve) => setTimeout(resolve, 5));
  const design = expectOk(
    await saveDesign({
      name,
      params: { ...DEFAULT_BIN_PARAMS, width, depth },
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
  return design.id;
}

const names = (designs: readonly { name: string }[] | null): string[] | undefined =>
  designs?.map((d) => d.name);

describe('useTrayDesigns', () => {
  beforeEach(async () => {
    resetAllStores();
    localStorage.clear();
    await resetDesignerDb();
    useLayoutStore.setState({
      layout: createTestLayout({
        drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(12) },
      }),
    });
  });

  it('lists the designs a layout can hold, those in the layout first, then by last edit', async () => {
    const pen = await saveBin('Pen cup', 1, 1);
    await saveBin('Bit tray', 3, 1);
    expectOk(
      await saveDesign({
        name: 'Rack',
        kind: 'toolRack',
        envelope: { widthMm: 84 } as never,
        structure: { kind: 'toolRack' } as never,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    await saveBin('Deep tray', 2, 2);
    const layout = useLayoutStore.getState().layout;
    useLayoutStore.setState({
      layout: {
        ...layout,
        bins: [
          createTestBin({ id: binId('a'), layerId: LAYER, linkedDesignId: pen }),
          createTestBin({ id: binId('b'), layerId: LAYER, linkedDesignId: pen }),
          createTestBin({ id: binId('s'), layerId: STAGING_ID, linkedDesignId: pen }),
        ],
      },
    });

    const { result } = renderHook(() => useTrayDesigns(''));
    await waitFor(() => expect(result.current.designs).not.toBeNull());
    expect(names(result.current.designs)).toEqual(['Pen cup', 'Deep tray', 'Bit tray']);
    expect(result.current.total).toBe(3);
    expect(result.current.designs?.[0]).toMatchObject({ inLayout: 2, width: 1, depth: 1 });
    expect(result.current.designs?.[1]?.inLayout).toBe(0);
  });

  it('marks a design too big for the drawer, and lets one that fits turned through', async () => {
    await saveBin('Long ruler box', 9, 1);
    await saveBin('Tall tray', 1, 5);
    const { result } = renderHook(() => useTrayDesigns(''));
    await waitFor(() => expect(result.current.designs).not.toBeNull());
    const fits = Object.fromEntries(result.current.designs?.map((d) => [d.name, d.fits]) ?? []);
    expect(fits).toEqual({ 'Long ruler box': false, 'Tall tray': true });
  });

  it('filters by name, and keeps the total of the whole list', async () => {
    await saveBin('Pen cup', 1, 1);
    await saveBin('Bit tray', 3, 1);
    await saveBin('Deep TRAY', 2, 2);
    const { result, rerender } = renderHook(({ query }) => useTrayDesigns(query), {
      initialProps: { query: '' },
    });
    await waitFor(() => expect(result.current.designs).not.toBeNull());
    rerender({ query: '  tray ' });
    expect(names(result.current.designs)).toEqual(['Deep TRAY', 'Bit tray']);
    expect(result.current.total).toBe(3);
    rerender({ query: 'drawer' });
    expect(result.current.designs).toEqual([]);
  });

  it('reads the list again when a design registers', async () => {
    const { result } = renderHook(() => useTrayDesigns(''));
    await waitFor(() => expect(result.current.designs).toEqual([]));
    const id = await saveBin('Pen cup', 1, 1);
    act(() => {
      upsertRegistryEntry({
        id,
        name: 'Pen cup',
        width: 1,
        depth: 1,
        height: 3,
        ...registryEdgeFields({}),
        updatedAt: new Date().toISOString(),
      });
    });
    await waitFor(() => expect(names(result.current.designs)).toEqual(['Pen cup']));
  });
});
