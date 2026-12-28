// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { CONSTRAINTS } from '@/core/constants';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignerStore } from '@/features/bin-designer/store';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { _resetDesignSaveGate, settleDesignSaves } from './designSaveGate';
import { useAutoSave } from './useAutoSave';
import { useCreateFromBin } from './useCreateFromBin';
import { useDesignerInit } from './useDesignerInit';
import { useDesignerUrlSync } from './useDesignerUrlSync';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const { GRID_MIN, GRID_MAX, MIN_BIN_HEIGHT } = CONSTRAINTS;

const open = () => useDesignerStore.getState();
const toasts = () => useToastStore.getState().toasts.map((toast) => toast.message);
const stored = async () =>
  expectOk(await DesignerStorage.listDesigns())
    .map(({ name, params }) => `${name} ${params?.width}x${params?.depth}x${params?.height}`)
    .sort();

/** The hooks of the designer page that load, save and name the open design, in their order. */
function openDesigner(width: number, depth: number, height: number): void {
  const size = `width=${width}&depth=${depth}&height=${height}`;
  window.history.replaceState({}, '', `/designer?createFrom=bin&linkBin=b1&name=Bin&${size}`);
  renderHook(() => {
    useDesignerInit();
    useCreateFromBin();
    useAutoSave();
    useDesignerUrlSync();
  });
}

describe('a design from a planner bin', () => {
  let mine: string;

  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useToastStore.setState({ toasts: [] });
    _resetDesignSaveGate();
    localStorage.clear();
    await DesignerStorage.clearDesigns();
    const params = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 6 };
    const design = { name: 'Mine', params, thumbnail: null, exportFileNameConfig: null };
    const saved = expectOk(await DesignerStorage.saveDesign(design));
    mine = saved.id;
    DesignerStorage.setActiveDesignId(saved.id);
  });

  afterEach(async () => {
    cleanup();
    await settleDesignSaves();
    window.history.replaceState({}, '', '/');
  });

  it.each([
    ['largest', GRID_MAX, GRID_MAX, GRID_MAX],
    ['smallest', GRID_MIN, GRID_MIN, MIN_BIN_HEIGHT],
  ])('opens with the size of the %s bin', async (_name, width, depth, height) => {
    openDesigner(width, depth, height);
    await waitFor(() => expect(open().currentDesignId).not.toBeNull());

    expect(open().params).toMatchObject({ width, depth, height });
    expect(open().currentDesignId).not.toBe(mine);
    expect(await stored()).toEqual([`Bin ${width}x${depth}x${height}`, 'Mine 2x2x6']);
  });

  it.each([
    [GRID_MAX + 0.5, 2, 3],
    [2, GRID_MAX + 0.5, 3],
    [2, 2, GRID_MAX + 1],
    [2, Infinity, 3],
    [NaN, 2, 3],
  ])('does not open with the size %sx%sx%s', async (width, depth, height) => {
    openDesigner(width, depth, height);
    await waitFor(() => expect(open().currentDesignId).toBe(mine));

    expect(open().params).toMatchObject({ width: 2, depth: 2, height: 6 });
    expect(window.location.search).toBe(`?id=${mine}`);
    expect(toasts()).toEqual(['binDesigner.designCreateFailed']);
    expect(await stored()).toEqual(['Mine 2x2x6']);
    expect(DesignerStorage.getActiveDesignId()).toBe(mine);
  });

  it('leaves the open design with its last edit when the size does not fit', async () => {
    const design = expectOk(await DesignerStorage.loadDesign(mine as never));
    open().loadDesign(design);
    open().setParams({ height: 7 });
    const { params, designSession } = open();

    openDesigner(GRID_MAX + 0.5, 2, 3);
    await act(settleDesignSaves);

    expect(open()).toMatchObject({ currentDesignId: mine, designSession });
    expect(open().params).toBe(params);
    expect(params.height).toBe(7);
    expect(window.location.search).toBe(`?id=${mine}`);
  });
});
