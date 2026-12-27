import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useToastStore } from '@/core/store/toast';
import { useDesignerStore } from '@/features/bin-designer/store';
import type { Cutout, CutoutArrayConfig } from '@/features/bin-designer/types';
import type * as PostHogModule from '@/shared/analytics/posthog';
import { detectRepeatPattern } from '@/shared/utils/cutoutRepeatDetect';
import { resetAllStores } from '@/test/testUtils';
import { useCutoutRepeatActions } from './useCutoutRepeatActions';

const trackEvent = vi.hoisted(() => vi.fn());

vi.mock('@/shared/analytics/posthog', async (load) => ({
  ...(await load<typeof PostHogModule>()),
  trackEvent,
}));

const cutout = (id: string, overrides: Partial<Cutout> = {}): Cutout => ({
  id,
  shape: 'rectangle',
  x: 0,
  y: 0,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

const pair: CutoutArrayConfig = {
  mode: 'staggered',
  cols: 2,
  rows: 1,
  pitchX: 14,
  pitchY: 14,
  count: 6,
  radius: 22,
  startAngle: 0,
  rotateToCenter: true,
};

const store = () => useDesignerStore.getState();
const lidCutouts = () => store().params.lid.cutouts ?? [];
const toasts = () => useToastStore.getState().toasts.map((toast) => toast.message);

// Oblong, because a square board hides a width and a depth that are swapped.
const BOARD = { binWidth: 120, binDepth: 40 };
const actionsFor = (shapes: readonly Cutout[], selected: readonly string[] = []) => {
  store().setCutoutEditorOpen(true, 'lid');
  for (const shape of shapes) store().addCutout(shape);
  const { result } = renderHook(() =>
    useCutoutRepeatActions({
      cutouts: lidCutouts(),
      selection: new Set(selected),
      groupContext: [],
      ...BOARD,
    })
  );
  const before = { shapes: lidCutouts(), steps: store().history.past.length };
  const expectNoChange = () => {
    expect(lidCutouts()).toEqual(before.shapes);
    expect(store().history.past).toHaveLength(before.steps);
    expect(trackEvent).not.toHaveBeenCalled();
  };
  return { actions: result.current, expectNoChange };
};

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  trackEvent.mockClear();
});

describe('useCutoutRepeatActions', () => {
  describe.each([
    ['handleFlattenArray', [cutout('m', { array: pair })]],
    ['handleFlattenGroupArray', ['m', 'n'].map((id) => cutout(id, { groupId: 'g', array: pair }))],
  ] as const)('%s', (name, repeated) => {
    const filler = (count: number) => Array.from({ length: count }, (_, i) => cutout(`f${i}`));

    it('reports the repeat that it flattened', () => {
      const { actions } = actionsFor(repeated);

      act(() => actions[name]('m'));

      expect(lidCutouts()).toHaveLength(repeated.length * 2);
      expect(trackEvent.mock.calls).toEqual([
        ['cutout_repeat_flattened', { mode: 'staggered', instances: 2 }],
      ]);
      expect(toasts()).toEqual([]);
    });

    it('says that a full board has no room, and leaves the repeat', () => {
      const { actions, expectNoChange } = actionsFor([
        ...repeated,
        ...filler(24 - repeated.length),
      ]);

      act(() => actions[name]('m'));

      expectNoChange();
      expect(toasts()).toEqual(['Not enough room to flatten this repeat. A lid holds at most 24.']);
    });

    it.each(['plain', 'gone'])('says nothing about a shape without a repeat (%s)', (id) => {
      const { actions, expectNoChange } = actionsFor([...repeated, cutout('plain')]);

      act(() => actions[name](id));

      expectNoChange();
      expect(toasts()).toEqual([]);
    });
  });

  const row = [cutout('a'), cutout('b', { x: 30 }), cutout('c', { x: 60 })];

  it('says nothing about a merge that the store refuses', () => {
    const detection = detectRepeatPattern(row, BOARD.binWidth, BOARD.binDepth);
    if (!detection) throw new Error('the row is not a pattern');
    const { actions, expectNoChange } = actionsFor([row[0], row[1], { ...row[2], locked: true }]);

    act(() => actions.handleMergeIntoRepeat(detection));

    expectNoChange();
    expect(toasts()).toEqual([]);
  });

  it.each([
    ['one shape', [cutout('a', { x: 60 })], { cols: 3, rows: 2 }],
    ['a row', row, { cols: 3, rows: 1 }],
  ])(
    'makes a repeat of %s that fits the width and the depth of the board',
    (_name, shapes, size) => {
      const { actions } = actionsFor(
        shapes,
        shapes.map((c) => c.id)
      );

      act(() => actions.handleMakeRepeat());

      expect(lidCutouts()).toMatchObject([{ id: 'a', array: size }]);
    }
  );

  it('makes no repeat without a selection', () => {
    const { actions, expectNoChange } = actionsFor([cutout('a')]);

    act(() => actions.handleMakeRepeat());

    expectNoChange();
  });
});
