// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreparedCall } from '@/agent/client/session';
import { CREATE_BIN_DESIGNS, createBinDesignsData } from '@/agent/contract';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import { registerBinDesignMaker } from '../adapter';
import type { BinDesignMaker } from '../adapter';
import { applyBinDesignsCall, binDesignsData, prepareBinDesignsCall } from './binDesignCalls';

vi.mock('@/shared/analytics/posthog/trackEvent', () => ({ trackEvent: vi.fn() }));
const collab = vi.hoisted(() => ({ isCollaborative: false }));
vi.mock(import('@/shared/hooks/useCollabMode'), async (original) => ({
  ...(await original()),
  getCollabMode: () => ({ ...collab, canEdit: true, shareId: null }),
}));

const t = (key: string): string => key;
const mutations = { updateBin: vi.fn() };
const SIZES = [
  { width: 2, depth: 3, height: 6, bins: 3 },
  { width: 1, depth: 1, height: 6, bins: 4 },
];
const PLAN = { designs: SIZES, left: 0, key: 'as shown' };
const maker = {
  plan: vi.fn<BinDesignMaker['plan']>(),
  create: vi.fn<BinDesignMaker['create']>(),
} satisfies BinDesignMaker;

const prepare = (input: unknown = {}): Promise<PreparedCall> =>
  prepareBinDesignsCall({ id: 'toolu_1', name: CREATE_BIN_DESIGNS, input }, t);
const apply = async (
  card: PreparedCall,
  signal?: AbortSignal,
  onLinked?: () => void
): Promise<unknown> => {
  const data = await applyBinDesignsCall(card, mutations, t, signal, onLinked);
  expect(createBinDesignsData.safeParse(data).success).toBe(true);
  return data;
};

beforeEach(() => {
  vi.resetAllMocks();
  collab.isCollaborative = false;
  resetAllStores();
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
  maker.plan.mockReturnValue(PLAN);
  maker.create.mockResolvedValue({ kind: 'linked', designs: 2, bins: 7, left: 0 });
  registerBinDesignMaker(() => Promise.resolve(maker));
});
afterEach(() => {
  registerBinDesignMaker(null);
});

describe('in a shared room', () => {
  const refused = { outcome: 'refused', reason: expect.stringContaining('shared room') };

  it('refuses at once, since the other members do not get the designs', async () => {
    collab.isCollaborative = true;
    expect((await prepare()).settled).toMatchObject(refused);
  });

  it('refuses at Apply when the reader joined a room after the card showed', async () => {
    const card = await prepare();
    collab.isCollaborative = true;
    expect(await apply(card)).toMatchObject(refused);
    expect(maker.create).not.toHaveBeenCalled();
  });
});

// Every shared layout has one id, so a card could not tell the one it is for from the next.
describe('for a shared layout that the reader did not save', () => {
  const preview = (source?: 'plan'): void => {
    const layout = createTestLayout();
    const none = undefined;
    useLayoutStore.setState({ layout, activeLayoutId: SHARED_PREVIEW_ID });
    useSharedPreviewStore
      .getState()
      .setSharedLayoutPreview(layout, 'Desk', none, none, none, none, none, source);
  };

  it('refuses at once, and takes an unsaved plan', async () => {
    preview();
    expect((await prepare()).settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('saves it'),
    });
    preview('plan');
    expect((await prepare()).settled).toBeUndefined();
  });
});

describe('prepareBinDesignsCall', () => {
  it('shows the designs that Apply makes', async () => {
    const card = await prepare();
    expect(card).toMatchObject({ kind: 'change', unavailable: false });
    expect(card.title).toBe('layoutExport.createDesigns');
    expect(card.settled).toBeUndefined();
    expect(binDesignsData(card)).toMatchObject({ layoutId: 'desk', designs: SIZES, left: 0 });
    expect(maker.create).not.toHaveBeenCalled();
  });

  it('refuses at once when no bin needs a design, and tells the two reasons apart', async () => {
    maker.plan.mockReturnValue({ ...PLAN, designs: [] });
    expect((await prepare()).settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('Each bin of the open layout links to a saved design'),
    });
    maker.plan.mockReturnValue({ ...PLAN, designs: [], left: 2 });
    expect((await prepare()).settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('2 bins'),
    });
  });

  it('refuses an input with a field', async () => {
    expect((await prepare({ sizes: [] })).settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('sizes'),
    });
  });

  it('is unavailable with no open layout, or when the code does not load', async () => {
    registerBinDesignMaker(() => Promise.reject(new Error('offline')));
    await expect(prepare()).rejects.toThrow('offline');
    registerBinDesignMaker(() => Promise.resolve(maker));
    useLayoutStore.setState({ activeLayoutId: null });
    expect(await prepare()).toMatchObject({ unavailable: true });
  });
});

describe('applyBinDesignsCall', () => {
  it('makes the designs, links the bins and gives the counts', async () => {
    const { signal } = new AbortController();
    const onLinked = vi.fn();
    maker.create.mockResolvedValue({ kind: 'linked', designs: 2, bins: 7, left: 1 });
    expect(await apply(await prepare(), signal, onLinked)).toEqual({
      outcome: 'applied',
      designs: 2,
      bins: 7,
      left: 1,
    });
    expect(maker.create).toHaveBeenCalledWith(mutations, expect.any(Function), {
      signal,
      isCurrent: expect.any(Function),
      onLinked,
    });
    expect(trackEvent).toHaveBeenCalledExactlyOnceWith('bin_designs_created', {
      source: 'ask_ai',
      designs: 2,
      bins: 7,
    });
  });

  it('refuses when another layout opened, or the bins changed, since the card', async () => {
    const card = await prepare();
    // The same sizes and counts can need other designs, such as at the other edge of the drawer.
    maker.plan.mockReturnValue({ ...PLAN, key: 'other' });
    expect(await apply(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('bins changed'),
    });
    useLayoutStore.setState({ activeLayoutId: layoutId('garage') });
    expect(await apply(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('another layout'),
    });
    expect(maker.create).not.toHaveBeenCalled();
  });

  it('checks the layout and the plan of the card again right before the links', async () => {
    const seen: (boolean | undefined)[] = [];
    maker.create.mockImplementation((_mutations, _name, options) => {
      const look = (): unknown => seen.push(options?.isCurrent?.());
      look();
      maker.plan.mockReturnValue({ ...PLAN, key: 'other' });
      look();
      maker.plan.mockReturnValue(PLAN);
      collab.isCollaborative = true;
      look();
      collab.isCollaborative = false;
      useLayoutStore.setState({ activeLayoutId: layoutId('garage') });
      look();
      return Promise.resolve({ kind: 'none', left: 0 });
    });
    expect(await apply(await prepare())).toMatchObject({ outcome: 'refused' });
    expect(seen).toEqual([true, false, false, false]);
  });

  it('says that nothing changed when a design does not save, or no bin took one', async () => {
    maker.create.mockResolvedValueOnce({ kind: 'failed' });
    expect(await apply(await prepare())).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('could not save'),
    });
    expect(trackEvent).not.toHaveBeenCalled();
    maker.create.mockResolvedValueOnce({ kind: 'none', left: 0 });
    expect(await apply(await prepare())).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('changed'),
    });
  });

  it('starts nothing after Stop', async () => {
    const card = await prepare();
    await expect(applyBinDesignsCall(card, mutations, t, AbortSignal.abort())).rejects.toThrow();
    expect(maker.create).not.toHaveBeenCalled();
  });
});
