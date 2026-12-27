import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { STAGING_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { binId, layerId } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useContextBoosts } from './commandPaletteContextBoosts';

const LAYER = layerId('layer1');

function boosts(bins: ReturnType<typeof createTestBin>[], selected: string[] = []) {
  useLayoutStore.setState({ layout: createTestLayout({ bins }) });
  useSelectionStore.getState().setActiveLayer(LAYER);
  useSelectionStore.getState().setSelectedBins(selected.map(binId));
  return renderHook(() => useContextBoosts()).result.current;
}

const placed = (id: string) => createTestBin({ id: binId(id), layerId: LAYER });
const stashed = (id: string) => createTestBin({ id: binId(id), layerId: STAGING_ID });

describe('useContextBoosts', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('raises the edit commands while a bin is selected', () => {
    expect(boosts([placed('a')])['delete-selected']).toBeLessThan(1);
    expect(boosts([placed('a')], ['a'])['delete-selected']).toBeGreaterThan(1);
  });

  it('raises a command for one bin, and the alignment for two or more', () => {
    const bins = [placed('a'), placed('b')];
    const one = boosts(bins, ['a']);
    expect(one['rotate-bin']).toBeGreaterThan(1);
    expect(one['align-left']).toBeLessThan(1);

    const two = boosts(bins, ['a', 'b']);
    expect(two['rotate-bin']).toBeLessThan(1);
    expect(two['align-left']).toBeGreaterThan(1);
  });

  it('lowers the stash commands while the stash is empty', () => {
    expect(boosts([placed('a')])['clear-staging']).toBeLessThan(1);
    expect(boosts([placed('a'), stashed('b')])['clear-staging']).toBeGreaterThan(1);
  });
});
