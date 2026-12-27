import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_LID_SLIDE_CONFIG } from '@/features/bin-designer/types/lid';
import type { BinParams, LidConfig, LidSlideConfig } from '@/features/bin-designer/types';
import { slideSagSafeThicknessMm } from '@/shared/utils/slideLidPlan';
import { slideLidPlanForParams } from '@/shared/utils/slideLidPlanForParams';
import { useLidSlide } from './useLidSlide';

function setup(lid: Partial<LidConfig> = {}, over: Partial<BinParams> = {}) {
  useDesignerStore.setState({
    ...useDesignerStore.getInitialState(),
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      ...over,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, attachment: 'slide', ...lid },
    },
  });
  return renderHook(() => useLidSlide()).result;
}

type SlideHook = ReturnType<typeof setup>['current'];

const storedSlide = () => useDesignerStore.getState().params.lid.slide;
const undoSteps = () => useDesignerStore.getState().history.past.length;

describe('useLidSlide', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('reads the factory slide while the design stores none', () => {
    const hook = setup();
    expect(hook.current.slide).toEqual(DEFAULT_LID_SLIDE_CONFIG);
    expect(storedSlide()).toBeUndefined();
  });

  it.each([
    [0.05, 0.1],
    [0.1, 0.1],
    [0.6, 0.6],
    [2, 0.6],
    [-1, 0.1],
  ])('holds a clearance of %s mm to the range: %s mm', (typed, stored) => {
    const hook = setup();
    act(() => hook.current.setClearance(typed));
    expect(storedSlide()?.clearanceMm).toBe(stored);
  });

  it.each([
    [0.23, 0.23],
    [0.234, 0.23],
    [0.236, 0.24],
    [0.1 + 0.2, 0.3],
  ])('rounds a clearance of %s mm to a hundredth, not to the step: %s mm', (typed, stored) => {
    const hook = setup();
    act(() => hook.current.setClearance(typed));
    expect(storedSlide()?.clearanceMm).toBe(stored);
  });

  // One edit per case: a later edit in a chain would cover a setting that an
  // earlier one lost. No start value is the factory one, so a reset shows.
  it.each<[string, (hook: SlideHook) => void, Partial<LidSlideConfig>]>([
    ['placement', (h) => h.setPlacement('recessed'), { placement: 'recessed' }],
    ['entry wall', (h) => h.setEntrySide('back'), { entrySide: 'back' }],
    ['pull', (h) => h.setPull('groove'), { pull: 'groove' }],
    ['detent', (h) => h.toggleDetent(), { detent: true }],
    ['clearance', (h) => h.setClearance(0.35), { clearanceMm: 0.35 }],
  ])('keeps the other slide settings on a new %s', (_, edit, changed) => {
    const start: LidSlideConfig = {
      placement: 'flush',
      entrySide: 'left',
      clearanceMm: 0.4,
      pull: 'tab',
      detent: false,
    };
    const hook = setup({ slide: start });
    act(() => edit(hook.current));
    expect(storedSlide()).toEqual({ ...start, ...changed });
  });

  it.each<[string, (hook: SlideHook) => void, Partial<typeof DEFAULT_LID_SLIDE_CONFIG>]>([
    ['placement', (h) => h.setPlacement('flush'), { placement: 'flush' }],
    ['entry wall', (h) => h.setEntrySide('right'), { entrySide: 'right' }],
    ['pull', (h) => h.setPull('tab'), { pull: 'tab' }],
    ['detent', (h) => h.toggleDetent(), { detent: false }],
    ['clearance', (h) => h.setClearance(0.35), { clearanceMm: 0.35 }],
  ])('makes one undo step and a complete config of a new %s', (_, edit, changed) => {
    const hook = setup();
    act(() => edit(hook.current));
    expect(undoSteps()).toBe(1);
    expect(storedSlide()).toEqual({ ...DEFAULT_LID_SLIDE_CONFIG, ...changed });
    expect(hook.current.slide).toEqual(storedSlide());

    act(() => useDesignerStore.getState().undo());
    expect(storedSlide()).toBeUndefined();
    expect(hook.current.slide).toEqual(DEFAULT_LID_SLIDE_CONFIG);

    act(() => useDesignerStore.getState().redo());
    expect(hook.current.slide).toEqual({ ...DEFAULT_LID_SLIDE_CONFIG, ...changed });
  });

  it('gives the span and the safe thickness of the plan, and follows the bin', () => {
    const hook = setup();
    const planSpan = () =>
      slideLidPlanForParams(useDesignerStore.getState().params).geometry?.freeSpanMm ?? 0;
    const narrow = planSpan();
    expect(narrow).toBeGreaterThan(0);
    expect(hook.current.freeSpanMm).toBe(narrow);
    expect(hook.current.sagThicknessMm).toBe(slideSagSafeThicknessMm(narrow));

    act(() => useDesignerStore.getState().setParam('width', 5));
    expect(planSpan()).toBeGreaterThan(narrow);
    expect(hook.current.freeSpanMm).toBe(planSpan());
    expect(hook.current.sagThicknessMm).toBe(slideSagSafeThicknessMm(planSpan()));
  });

  it('has no span to report when the plan refuses the bin', () => {
    const hook = setup({}, { cellMask: { cols: 3, rows: 2, cells: [1, 1, 1, 1, 1, 0] } });
    expect(slideLidPlanForParams(useDesignerStore.getState().params).geometry).toBeNull();
    expect(hook.current.freeSpanMm).toBeNull();
    expect(hook.current.sagThicknessMm).toBeNull();
  });
});
