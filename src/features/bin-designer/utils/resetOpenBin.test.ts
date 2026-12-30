import { beforeEach, describe, expect, it } from 'vitest';
import { useLayoutStore } from '@/core/store/layout';
import { useToastStore } from '@/core/store/toast';
import { designId, mm } from '@/core/types';
import { getStaticTranslation } from '@/i18n';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { saveDefaultParams } from '../storage/defaultParamsStorage';
import { useDesignerStore } from '../store/designer';
import { useDesignPreviewStore } from '../store/designPreview';
import type { DesignPreviewSession } from '../store/designPreview';
import type { SavedDesign } from '../types';
import { resetOpenBin } from './resetOpenBin';

const store = () => useDesignerStore.getState();
const toasts = () => useToastStore.getState().toasts;
const reset = (): void => resetOpenBin(getStaticTranslation);

const pens: SavedDesign = {
  id: designId('pens'),
  name: 'Pens',
  params: { ...DEFAULT_BIN_PARAMS, width: 4, depth: 3 },
  thumbnail: null,
  exportFileNameConfig: null,
  createdAt: '2026-01-27T00:00:00.000Z',
  updatedAt: '2026-01-27T00:00:00.000Z',
};

describe('resetOpenBin', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAllStores();
    useDesignPreviewStore.setState(useDesignPreviewStore.getInitialState());
    useDesignerStore.setState(useDesignerStore.getInitialState());
    store().loadDesign(pens);
  });

  it('puts settings, compartments and texts back, and keeps the name and the id', () => {
    store().setCompartmentGrid(2, 2);
    store().setCompartmentText(0, 'AA');
    store().setFloorText('Cables');

    reset();

    expect(store().params).toEqual(DEFAULT_BIN_PARAMS);
    expect(store()).toMatchObject({ designName: 'Pens', currentDesignId: 'pens' });
  });

  it('is one step, which Undo in the toast takes back', async () => {
    store().setCompartmentGrid(2, 2);
    store().setCompartmentText(0, 'AA');
    const { params, history } = store();

    reset();

    expect(store().history.past).toHaveLength(history.past.length + 1);
    expect(toasts()).toMatchObject([{ message: 'Bin reset', action: { label: 'Undo' } }]);
    await toasts()[0].action?.onClick();
    expect(store().params).toEqual(params);
    expect(store().history.past).toHaveLength(history.past.length);
  });

  it('uses the defaults for new bins that the person set', () => {
    saveDefaultParams({ ...DEFAULT_BIN_PARAMS, width: 1, wallThickness: 2 });
    reset();
    expect(store().params).toMatchObject({ width: 1, wallThickness: 2 });
  });

  it('adds no step to a bin that is at its start settings already', () => {
    useLayoutStore.setState((state) => ({
      layout: { ...state.layout, gridUnitMm: mm(50) },
    }));
    store().loadDesign({ ...pens, params: { ...DEFAULT_BIN_PARAMS, gridUnitMm: 50 } });
    store().setParam('width', 5);
    store().undo();

    reset();

    expect(store().history.past).toEqual([]);
    expect(store().history.future).toHaveLength(1);
    expect(toasts()).toMatchObject([{ message: 'Bin reset' }]);
    expect(toasts()[0].action).toBeUndefined();
  });

  it('changes nothing while Ask AI shows a preview, and says why', () => {
    useDesignPreviewStore.setState({ session: {} as DesignPreviewSession });
    reset();
    expect(store().params.width).toBe(4);
    expect(toasts()).toMatchObject([{ message: 'Apply or discard the preview first' }]);
  });
});
