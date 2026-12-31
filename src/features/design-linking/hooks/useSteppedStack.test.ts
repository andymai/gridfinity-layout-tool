import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, ok, storageNotFound } from '@/core/result';
import { useLayoutStore, useSelectionStore, useToastStore } from '@/core/store';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin } from '@/core/types';
import { loadDesign } from '@/features/bin-designer';
import type * as BinDesigner from '@/features/bin-designer';
import type { SavedDesign } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { buildSteppedStack } from './buildSteppedStack';
import type * as BuildSteppedStack from './buildSteppedStack';
import { useSteppedStack } from './useSteppedStack';

vi.mock('@/features/bin-designer', async (original) => ({
  ...(await original<typeof BinDesigner>()),
  loadDesign: vi.fn(),
}));
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));
vi.mock('./buildSteppedStack', async (original) => ({
  ...(await original<typeof BuildSteppedStack>()),
  buildSteppedStack: vi.fn(),
}));

const saved = {
  id: designId('d1'),
  name: 'Screws',
  params: {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 3,
    height: 3,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
    lowFront: { side: 'front', heightMm: 10, angleDeg: 60 },
  },
} as SavedDesign;

const [ground, above] = [layerId('ground'), layerId('above')];

const at = (id: string, on: typeof ground, depth: number): Bin =>
  createTestBin({
    id: binId(id),
    layerId: on,
    x: gridUnits(0),
    y: gridUnits(3 - depth),
    width: gridUnits(2),
    depth: gridUnits(depth),
    height: heightUnits(3),
    linkedDesignId: designId('d1'),
  });

const low = at('low', ground, 3);

const messages = (): string[] => useToastStore.getState().toasts.map(({ message }) => message);

function open(bins: Bin[]): void {
  useLayoutStore.setState({
    layout: createTestLayout({
      drawer: { width: gridUnits(4), depth: gridUnits(4), height: heightUnits(20) },
      layers: [
        { id: ground, name: 'Layer 1', height: heightUnits(3) },
        { id: above, name: 'Layer 2', height: heightUnits(3) },
      ],
      bins,
    }),
  });
}

beforeEach(() => {
  resetAllStores();
  vi.mocked(loadDesign).mockResolvedValue(ok(saved));
  vi.mocked(buildSteppedStack).mockReset();
  open([low]);
});

describe('useSteppedStack', () => {
  it('plans the stack when the design is loaded', async () => {
    const { result } = renderHook(() => useSteppedStack(low));
    expect(result.current).toMatchObject({ isLoading: true, plan: null });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.plan?.tiers).toHaveLength(2);
  });

  it('has no plan when the design does not load', async () => {
    vi.mocked(loadDesign).mockResolvedValue(err(storageNotFound('d1')));
    const { result } = renderHook(() => useSteppedStack(low));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.plan).toBeNull();
  });

  it('selects the top bin on its layer and counts the bins that stand', async () => {
    vi.mocked(buildSteppedStack).mockImplementation(() => {
      open([low, at('top', above, 2)]);
      return Promise.resolve([binId('top')]);
    });
    const { result } = renderHook(() => useSteppedStack(low));
    await act(async () => expect(await result.current.build(3)).toBe(true));
    expect(useSelectionStore.getState()).toMatchObject({
      activeLayerId: above,
      selectedBinIds: ['top'],
    });
    expect(messages()).toEqual(['Built a stepped stack of 2 bins.']);
  });

  it('keeps the selection and says so when nothing was built', async () => {
    vi.mocked(buildSteppedStack).mockResolvedValue(null);
    useSelectionStore.setState({ activeLayerId: ground, selectedBinIds: [low.id] });
    const { result } = renderHook(() => useSteppedStack(low));
    await act(async () => expect(await result.current.build(2)).toBe(false));
    expect(useSelectionStore.getState()).toMatchObject({
      activeLayerId: ground,
      selectedBinIds: ['low'],
    });
    expect(messages()).toEqual(['Could not build the stepped stack.']);
  });

  it('reports a build that throws and answers as for one that failed', async () => {
    const fault = new Error('no command bus');
    vi.mocked(buildSteppedStack).mockRejectedValue(fault);
    const { result } = renderHook(() => useSteppedStack(low));
    await act(async () => expect(await result.current.build(2)).toBe(false));
    expect(captureException).toHaveBeenCalledWith(fault, { source: 'stepped_stack' });
    expect(messages()).toEqual(['Could not build the stepped stack.']);
  });
});
