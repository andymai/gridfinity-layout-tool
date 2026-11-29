import { beforeEach, describe, expect, it } from 'vitest';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { applyBaseplateCall, prepareBaseplateCall } from './baseplateCalls';
import type { BaseplateCallData } from './baseplateCalls';

const call = (set: { path: string; value: unknown }[]) => ({
  id: 'toolu_b',
  name: 'propose_baseplate_changes',
  input: { summary: 'Add magnets', set },
});

beforeEach(() => {
  resetAllStores();
  useLayoutStore.setState({
    layout: createTestLayout({ baseplateParams: DEFAULT_BASEPLATE_PARAMS }),
    activeLayoutId: layoutId('desk'),
  });
});

describe('baseplate calls', () => {
  it('prepares the changes on the open layout, and applies them as one undo step', async () => {
    const prepared = prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]));
    expect(prepared).toMatchObject({
      kind: 'change',
      title: 'Add magnets',
      unavailable: false,
      data: {
        tool: 'baseplate',
        layoutId: 'desk',
        changes: [{ path: 'magnetHoles', from: false, to: true }],
        params: { magnetHoles: true },
      },
    });
    expect(prepared.settled).toBeUndefined();
    const steps = useHistoryStore.getState().past.length;
    const result = await applyBaseplateCall(prepared, createCqrsMutations(commandBus));
    expect(result).toEqual({ outcome: 'applied' });
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetHoles).toBe(true);
    expect(useHistoryStore.getState().past).toHaveLength(steps + 1);
  });

  it('sends a refused set back at once, and needs a layout of the reader', () => {
    expect(prepareBaseplateCall(call([{ path: 'paddingLeft', value: 999 }])).settled).toMatchObject(
      { outcome: 'refused', path: 'paddingLeft' }
    );
    useLayoutStore.setState({ activeLayoutId: null });
    expect(prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]))).toMatchObject({
      unavailable: true,
    });
  });

  it('refuses to apply on another layout than the one the card was for', async () => {
    const prepared = prepareBaseplateCall(call([{ path: 'magnetHoles', value: true }]));
    expect((prepared.data as BaseplateCallData).layoutId).toBe('desk');
    useLayoutStore.setState({ activeLayoutId: layoutId('garage') });
    expect(await applyBaseplateCall(prepared, createCqrsMutations(commandBus))).toMatchObject({
      outcome: 'refused',
    });
    expect(useLayoutStore.getState().layout.baseplateParams?.magnetHoles).toBe(false);
  });
});
