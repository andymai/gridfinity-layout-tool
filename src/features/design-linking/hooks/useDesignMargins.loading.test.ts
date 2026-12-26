import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const chunk = vi.hoisted(() => {
  let arrive = (): void => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return { arrived, arrive: () => arrive() };
});
vi.mock('./watchMargins', async (importOriginal) => {
  await chunk.arrived;
  return importOriginal();
});
vi.mock('@/shared/analytics/posthog', () => ({
  trackDesignCreated: () => {},
  trackEvent: () => {},
}));
import { commandBus, createCommand } from '@/core/cqrs';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { DesignId, LayoutId } from '@/core/types';
import { loadDesign, registerDesign, saveDesign } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { useDesignMargins } from './useDesignMargins';

async function design(name: string): Promise<DesignId> {
  const saved = expectOk(
    await saveDesign({
      name,
      params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3 },
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
  registerDesign(saved);
  return saved.id;
}

const open = (id: LayoutId, linkedDesignId: DesignId): void =>
  act(() =>
    useLayoutStore.getState().importLayout(
      createTestLayout({
        drawer: { width: gridUnits(8), depth: gridUnits(4), height: heightUnits(12) },
        baseplateParams: {
          magnetHoles: false,
          magnetDiameter: mm(6),
          magnetDepth: mm(2),
          paddingLeft: mm(8),
          paddingRight: mm(0),
          paddingFront: mm(0),
          paddingBack: mm(0),
        },
        bins: [
          createTestBin({
            id: binId('a'),
            x: gridUnits(0),
            y: gridUnits(1),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            linkedDesignId,
          }),
        ],
      }),
      id,
      'init'
    )
  );
const update = (updates: Record<string, unknown>): void =>
  act(() => {
    commandBus.dispatch(createCommand('bin.update', { id: binId('a'), updates }));
  });
const leftOf = async (id: DesignId): Promise<number | undefined> =>
  expectOk(await loadDesign(id)).params?.overhang?.left;

beforeEach(() => {
  resetAllStores();
  useLibraryStore.setState((state) => ({ library: { ...state.library, entries: [] } }));
  localStorage.clear();
  registerLinkedSlantResolver(() => ({ width: 2, depth: 2, height: 3 }));
});
afterEach(() => registerLinkedSlantResolver(null));

it('follows the edits of the open layout that came while the watcher was still loading', async () => {
  const [first, second] = [await design('First'), await design('Second')];
  renderHook(() => useDesignMargins());
  open(layoutId('one'), first);
  update({ extendToMargin: true });
  open(layoutId('two'), second);
  update({ extendToMargin: true });
  update({ label: 'Pens' });
  act(() => chunk.arrive());
  await waitFor(async () => expect(await leftOf(second)).toBe(8));
  expect(await leftOf(first)).toBe(0);
});
