import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_LID_SLIDE_CONFIG } from '@/features/bin-designer/types/lid';
import type { BinParams, LidConfig } from '@/features/bin-designer/types';
import { slideSagSafeThicknessMm } from '@/shared/utils/slideLidPlan';
import { slideLidPlanForParams } from '@/shared/utils/slideLidPlanForParams';
import { useLidSection } from '../LidSection/useLidSection';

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
  return renderHook(() => {
    const { state, handlers } = useLidSection();
    return {
      slide: state.slide,
      freeSpanMm: state.slideFreeSpanMm,
      sagThicknessMm: state.slideSagThicknessMm,
      setPlacement: handlers.setSlidePlacement,
      setEntrySide: handlers.setSlideEntrySide,
      setPull: handlers.setSlidePull,
      toggleDetent: handlers.toggleSlideDetent,
      setClearance: handlers.setSlideClearance,
    };
  }).result;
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

  it('keeps the other slide settings on each edit', () => {
    const hook = setup({
      slide: {
        placement: 'flush',
        entrySide: 'left',
        clearanceMm: 0.4,
        pull: 'tab',
        detent: false,
      },
    });
    act(() => hook.current.setPlacement('recessed'));
    act(() => hook.current.setEntrySide('back'));
    act(() => hook.current.setPull('groove'));
    act(() => hook.current.toggleDetent());
    act(() => hook.current.setClearance(0.35));
    expect(storedSlide()).toEqual({
      placement: 'recessed',
      entrySide: 'back',
      clearanceMm: 0.35,
      pull: 'groove',
      detent: true,
    });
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
