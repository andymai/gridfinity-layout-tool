import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { LocaleProvider } from '@/i18n';
import en from '@/i18n/locales/en';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { err, isOk, ok, storageQuotaExceeded } from '@/core/result';
import { readLayout } from '@/core/storage';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import type { DesignStorePort, SaveDesignInput } from '@/core/storage/designStorePort';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { listNoDesignSummaries, prepareBinParamsAsIs } from '@/test/mocks/designStorePort';
import { SharedLayoutBanner } from '@/features/cloud-share/components/SharedLayoutBanner/SharedLayoutBanner';

vi.unmock('@/i18n');

const saveDesign = vi.fn<DesignStorePort['saveDesign']>();
const port: DesignStorePort = {
  loadDesign: vi.fn(),
  saveDesign,
  prepareBinParams: prepareBinParamsAsIs,
  listDesignSummaries: listNoDesignSummaries,
};

let saved = 0;
const savesAll = async (input: SaveDesignInput) => {
  saved += 1;
  return ok({ id: designId(`made-${saved}`), name: input.name, updatedAt: '2026-12-24T00:00:00Z' });
};

const bin = (id: string, x: number, width: number, extra: Partial<Bin> = {}): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(0),
    width: gridUnits(width),
    depth: gridUnits(1),
    height: heightUnits(6),
    ...extra,
  });

function openPlan(): Layout {
  const base = createTestLayout({ name: 'Kitchen drawer' });
  const layerId = base.layers[0].id;
  const layout = {
    ...base,
    bins: [
      bin('spatula-1', 0, 2, { layerId }),
      bin('spatula-2', 2, 2, { layerId }),
      bin('ladle', 4, 3, { layerId }),
      bin('spoons', 7, 1, { layerId }),
    ],
  };
  useLayoutStore.setState({ layout, activeLayoutId: SHARED_PREVIEW_ID });
  useSharedPreviewStore
    .getState()
    .setSharedLayoutPreview(
      layout,
      layout.name,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'plan',
      [binId('spatula-1'), binId('spatula-2'), binId('ladle')]
    );
  render(
    <LocaleProvider initialLocale="en">
      <SharedLayoutBanner />
    </LocaleProvider>
  );
  return layout;
}

async function save(): Promise<Layout> {
  fireEvent.click(await screen.findByRole('button', { name: en['share.banner.saveToMyLayouts'] }));
  await waitFor(() => expect(useSharedPreviewStore.getState().sharedPreview).toBeNull());
  const { activeLayoutId } = useLayoutStore.getState();
  if (activeLayoutId === null) throw new Error('no saved layout');
  const stored = await readLayout(activeLayoutId);
  if (!isOk(stored) || stored.value === null) throw new Error('layout not stored');
  return stored.value;
}

const linksOf = (layout: Layout): Record<string, string | undefined> =>
  Object.fromEntries(layout.bins.map((b) => [b.id, b.linkedDesignId]));

describe('SharedLayoutBanner, a plan with no stacking lip', () => {
  beforeEach(() => {
    resetAllStores();
    useLibraryStore.setState({ isLoaded: true });
    saved = 0;
    saveDesign.mockReset();
    registerDesignStorePort(port);
  });

  afterEach(() => {
    resetDesignStorePort();
  });

  it('makes one design for each size at the save, and links each bin to it', async () => {
    saveDesign.mockImplementation(savesAll);
    openPlan();
    expect(saveDesign).not.toHaveBeenCalled();
    const layout = await save();
    expect(saveDesign).toHaveBeenCalledTimes(2);
    const params = saveDesign.mock.calls.map(([input]) => input.params);
    expect(params).toEqual([
      { width: 2, depth: 1, height: 6, base: { stackingLip: false } },
      { width: 3, depth: 1, height: 6, base: { stackingLip: false } },
    ]);
    expect(saveDesign.mock.calls.map(([input]) => input.name)).toEqual([
      '2 × 1 × 6 bin, no lip',
      '3 × 1 × 6 bin, no lip',
    ]);
    expect(linksOf(layout)).toEqual({
      'spatula-1': 'made-1',
      'spatula-2': 'made-1',
      ladle: 'made-2',
      spoons: undefined,
    });
  });

  it('follows the bins that the maker changed, deleted or linked before the save', async () => {
    saveDesign.mockImplementation(savesAll);
    const layout = openPlan();
    useLayoutStore.setState({
      layout: {
        ...layout,
        bins: layout.bins
          .filter((b) => b.id !== 'spatula-2')
          .map((b) =>
            b.id === 'ladle'
              ? { ...b, linkedDesignId: designId('own') }
              : b.id === 'spatula-1'
                ? { ...b, height: heightUnits(4) }
                : b
          ),
      },
    });
    const stored = await save();
    expect(saveDesign.mock.calls.map(([input]) => input.params)).toEqual([
      { width: 2, depth: 1, height: 4, base: { stackingLip: false } },
    ]);
    expect(linksOf(stored)).toEqual({ 'spatula-1': 'made-1', ladle: 'own', spoons: undefined });
  });

  it('makes no design when the maker discards the plan', async () => {
    saveDesign.mockImplementation(savesAll);
    openPlan();
    fireEvent.click(screen.getByRole('button', { name: en['share.banner.discardConfirm'] }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: en['share.banner.discardConfirm'],
      })
    );
    await waitFor(() => expect(useSharedPreviewStore.getState().sharedPreview).toBeNull());
    expect(saveDesign).not.toHaveBeenCalled();
  });

  it('keeps the plan from being discarded while its designs are being made', async () => {
    let finish: () => void = () => undefined;
    saveDesign.mockImplementation(
      (input) =>
        new Promise((resolve) => {
          finish = () => resolve(savesAll(input));
        })
    );
    openPlan();
    fireEvent.click(screen.getByRole('button', { name: en['share.banner.saveToMyLayouts'] }));
    await waitFor(() => expect(saveDesign).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: en['share.banner.discardConfirm'] })).toBeDisabled();
    expect(screen.getByRole('button', { name: en['share.banner.saveToMyLayouts'] })).toBeDisabled();
    finish();
    await waitFor(() => expect(saveDesign).toHaveBeenCalledTimes(2));
    finish();
    await waitFor(() => expect(useSharedPreviewStore.getState().sharedPreview).toBeNull());
  });

  it('keeps the edits that the maker makes while its designs are being made', async () => {
    let finish: () => void = () => undefined;
    saveDesign.mockImplementation(
      (input) =>
        new Promise((resolve) => {
          finish = () => resolve(savesAll(input));
        })
    );
    openPlan();
    fireEvent.click(screen.getByRole('button', { name: en['share.banner.saveToMyLayouts'] }));
    await waitFor(() => expect(saveDesign).toHaveBeenCalled());
    const current = useLayoutStore.getState().layout;
    useLayoutStore.setState({
      layout: {
        ...current,
        bins: [
          ...current.bins.map((b) => (b.id === 'spatula-2' ? { ...b, width: gridUnits(3) } : b)),
          bin('added', 8, 1, { layerId: current.layers[0].id }),
        ],
      },
    });
    finish();
    await waitFor(() => expect(saveDesign).toHaveBeenCalledTimes(2));
    finish();
    await waitFor(() => expect(useSharedPreviewStore.getState().sharedPreview).toBeNull());
    const { activeLayoutId } = useLayoutStore.getState();
    if (activeLayoutId === null) throw new Error('no saved layout');
    const stored = await readLayout(activeLayoutId);
    if (!isOk(stored) || stored.value === null) throw new Error('layout not stored');
    expect(stored.value.bins.find((b) => b.id === 'spatula-2')?.width).toBe(3);
    expect(linksOf(stored.value)).toEqual({
      'spatula-1': 'made-1',
      'spatula-2': 'made-2',
      ladle: 'made-2',
      spoons: undefined,
      added: undefined,
    });
  });

  it('makes no design when the plan is discarded before the save takes its turn', async () => {
    saveDesign.mockImplementation(savesAll);
    openPlan();
    const { entries } = useLibraryStore.getState().library;
    let release: () => void = () => undefined;
    const held = queueLibraryWrite(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        })
    );
    fireEvent.click(screen.getByRole('button', { name: en['share.banner.saveToMyLayouts'] }));
    await Promise.resolve();
    useSharedPreviewStore.getState().clearSharedLayoutPreview();
    release();
    await held;
    await queueLibraryWrite(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(saveDesign).not.toHaveBeenCalled();
    expect(useLibraryStore.getState().library.entries).toEqual(entries);
  });

  it('says which bins keep their lip because they are no longer on the top layer', async () => {
    saveDesign.mockImplementation(savesAll);
    const layout = openPlan();
    const upper = layerId('upper');
    useLayoutStore.setState({
      layout: {
        ...layout,
        layers: [...layout.layers, { id: upper, name: 'Upper', height: heightUnits(3) }],
        bins: [...layout.bins, bin('lid', 0, 1, { layerId: upper })],
      },
    });
    const stored = await save();
    expect(saveDesign).not.toHaveBeenCalled();
    expect(linksOf(stored)['spatula-1']).toBeUndefined();
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
      en['share.banner.noLipKeptLip']
    );
  });

  it('saves the layout with plain bins where a design does not save, and says so', async () => {
    saveDesign.mockImplementation(async (input) =>
      (input.params as { width: number }).width === 3
        ? err(storageQuotaExceeded())
        : savesAll(input)
    );
    openPlan();
    const layout = await save();
    expect(linksOf(layout)).toEqual({
      'spatula-1': 'made-1',
      'spatula-2': 'made-1',
      ladle: undefined,
      spoons: undefined,
    });
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
      en['share.banner.noLipDesignsFailed']
    );
  });
});
