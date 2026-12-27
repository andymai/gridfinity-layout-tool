import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_LID_HINGE_CONFIG } from '@/features/bin-designer/types/lid';
import type { BinParams, LidConfig, LidHingeConfig } from '@/features/bin-designer/types';
import { hingePinLengths } from '@/shared/utils/hingeLidPlan';
import { useLidHinge } from './useLidHinge';

function setup(lid: Partial<LidConfig> = {}, over: Partial<BinParams> = {}) {
  useDesignerStore.setState({
    ...useDesignerStore.getInitialState(),
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 3,
      depth: 2,
      ...over,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, attachment: 'hinge', ...lid },
    },
  });
  return renderHook(() => useLidHinge()).result;
}

type HingeHook = ReturnType<typeof setup>['current'];

const storedLid = () => useDesignerStore.getState().params.lid;
const undoSteps = () => useDesignerStore.getState().history.past.length;

describe('useLidHinge', () => {
  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('reads the factory hinge while the design stores none', () => {
    const hook = setup();
    expect(hook.current.hinge).toEqual(DEFAULT_LID_HINGE_CONFIG);
    expect(storedLid().hinge).toBeUndefined();
  });

  it.each([
    [0.05, 0.15],
    [0.15, 0.15],
    [0.4, 0.4],
    [2, 0.4],
    [-1, 0.15],
  ])('holds a fit of %s mm to the range: %s mm', (typed, stored) => {
    const hook = setup();
    act(() => hook.current.setFit(typed));
    expect(storedLid().hinge?.fitClearanceMm).toBe(stored);
  });

  it.each([
    [0.23, 0.23],
    [0.234, 0.23],
    [0.236, 0.24],
    [0.1 + 0.2, 0.3],
  ])('rounds a fit of %s mm to a hundredth, not to the step: %s mm', (typed, stored) => {
    const hook = setup();
    act(() => hook.current.setFit(typed));
    expect(storedLid().hinge?.fitClearanceMm).toBe(stored);
  });

  it('writes a complete config on the first edit', () => {
    const hook = setup();
    act(() => hook.current.setFit(0.3));
    expect(storedLid().hinge).toEqual({ ...DEFAULT_LID_HINGE_CONFIG, fitClearanceMm: 0.3 });
    expect(hook.current.hinge).toEqual(storedLid().hinge);
  });

  // One edit per case: a later edit in a chain would cover a setting that an
  // earlier one lost. No start value is the factory one, so a reset shows.
  it.each<[string, (hook: HingeHook) => void, Partial<LidHingeConfig>]>([
    ['wall', (h) => h.setSide('right'), { side: 'right' }],
    ['catch', (h) => h.setCatch('none'), { catchMode: 'none' }],
    ['fit', (h) => h.setFit(0.35), { fitClearanceMm: 0.35 }],
  ])('keeps the other hinge settings on a new %s', (_, edit, changed) => {
    const start: LidHingeConfig = { side: 'left', catchMode: 'magnets', fitClearanceMm: 0.2 };
    const hook = setup({ hinge: start });
    act(() => edit(hook.current));
    expect(storedLid().hinge).toEqual({ ...start, ...changed });
  });

  it('undoes and redoes a wall change and the grip it moves as one step', () => {
    const lift = { front: true, back: false, left: false, right: false };
    const hook = setup({ grip: { ...DEFAULT_BIN_PARAMS.lid.grip, mode: 'scallop', sides: lift } });
    const before = storedLid();

    act(() => hook.current.setSide('front'));
    expect(undoSteps()).toBe(1);
    expect(storedLid().grip.sides).toEqual({ ...lift, front: false, back: true });

    act(() => useDesignerStore.getState().undo());
    expect(storedLid()).toEqual(before);
    expect(hook.current.hinge.side).toBe('back');

    act(() => useDesignerStore.getState().redo());
    expect(hook.current.hinge.side).toBe('front');
    expect(storedLid().grip.sides.back).toBe(true);
  });

  it.each([
    ['catch', 'catchMode', 'none'],
    ['fit', 'fitClearanceMm', 0.35],
  ] as const)('makes one undo step of a new %s', (kind, field, value) => {
    const hook = setup();
    act(() => (kind === 'catch' ? hook.current.setCatch('none') : hook.current.setFit(0.35)));
    expect(undoSteps()).toBe(1);
    expect(hook.current.hinge[field]).toBe(value);

    act(() => useDesignerStore.getState().undo());
    expect(hook.current.hinge).toEqual(DEFAULT_LID_HINGE_CONFIG);

    act(() => useDesignerStore.getState().redo());
    expect(hook.current.hinge[field]).toBe(value);
  });

  it('gives the pin lengths of the plan, and follows the bin', () => {
    const hook = setup();
    const short = hook.current.pinLengths;
    expect(short).toHaveLength(1);
    expect(short).toEqual(hingePinLengths(useDesignerStore.getState().params));

    act(() => useDesignerStore.getState().setParam('width', 5));
    expect(hook.current.pinLengths[0]).toBeGreaterThan(short[0]);
    expect(hook.current.pinLengths).toEqual(hingePinLengths(useDesignerStore.getState().params));
  });
});
