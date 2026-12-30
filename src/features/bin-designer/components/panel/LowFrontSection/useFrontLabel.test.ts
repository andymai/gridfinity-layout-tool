import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import type { LowFrontConfig } from '@/features/bin-designer/types/lowFront';
import { resetAllStores } from '@/test/testUtils';
import { useSettingsStore } from '@/core/store/settings';
import { useFrontLabel } from './useFrontLabel';

const LOW: LowFrontConfig = { side: 'front', heightMm: 14, angleDeg: 45 };

function setParams(front: Partial<LowFrontConfig>, over: Partial<BinParams> = {}): void {
  useDesignerStore.setState((s) => ({
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 3,
      height: 6,
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        cells: [0, 1],
        compartmentTexts: ['M3', 'M4'],
      },
      lowFront: { ...LOW, ...front },
      ...over,
    },
    generation: { ...s.generation, mesh: null },
  }));
}

function setOverflow(...indices: number[]): void {
  const labelTextOverflow = indices.map((index) => ({ scope: 'lowFront', index }));
  useDesignerStore.setState((s) => ({
    generation: { ...s.generation, mesh: { labelTextOverflow } as never },
  }));
}

function setNozzle(nozzleSizeMm: number): void {
  useSettingsStore.setState((s) => ({
    settings: { ...s.settings, printSettings: { ...s.settings.printSettings, nozzleSizeMm } },
  }));
}

const stored = (): LowFrontConfig | undefined => useDesignerStore.getState().params.lowFront;
const hook = () => renderHook(() => useFrontLabel()).result;

beforeEach(() => {
  resetAllStores();
  setParams({});
});

describe('useFrontLabel', () => {
  it('turns on with one wide plate, and off without a trace', () => {
    const result = hook();
    expect(result.current.state).toMatchObject({ enabled: false, plates: 'wide', fields: [] });
    act(() => result.current.handlers.toggle());
    expect(stored()?.label).toEqual({ plates: 'wide' });
    act(() => result.current.handlers.toggle());
    expect(stored()).toEqual(LOW);
  });

  it('writes nothing while the front is not low', () => {
    setParams({}, { lowFront: undefined });
    const result = hook();
    act(() => {
      result.current.handlers.toggle();
      result.current.handlers.setPlates('cells');
      result.current.handlers.commitWideText('Screws');
    });
    expect(stored()).toBeUndefined();
  });

  it('adds no undo step when the same plates or the same text come again', () => {
    setParams({ label: { plates: 'wide' } });
    const result = hook();
    const before = useDesignerStore.getState().params;
    act(() => {
      result.current.handlers.setPlates('wide');
      result.current.handlers.commitWideText(' M3 ');
    });
    expect(useDesignerStore.getState().params).toBe(before);
  });

  it('follows the first compartment until the wide plate has its own text', () => {
    setParams({ label: { plates: 'wide' } });
    const result = hook();
    expect(result.current.state.fields).toEqual([
      { compartmentId: null, displayNumber: 1, value: 'M3', overflows: false },
    ]);
    act(() => result.current.handlers.commitWideText(' Screws '));
    expect(stored()?.label).toEqual({ plates: 'wide', text: 'Screws' });
    act(() => result.current.handlers.commitWideText('M3'));
    expect(stored()?.label).toEqual({ plates: 'wide' });
  });

  it('marks the compartment whose text is too long for its plate', () => {
    setParams({ label: { plates: 'cells' } });
    setOverflow(1);
    const fields = hook().current.state.fields;
    expect(fields.map(({ value, overflows }) => [value, overflows])).toEqual([
      ['M3', false],
      ['M4', true],
    ]);
  });

  it('locks in a bin that is too low for the slot, but not while the label is on', () => {
    setParams({}, { height: 2 });
    expect(hook().current.meta.locked).toBe('This bin is too short');
    setParams({ label: { plates: 'wide' } }, { height: 2 });
    const on = hook().current;
    expect(on.meta.locked).toBeUndefined();
    expect(on.state).toMatchObject({
      problem: 'This bin is too short',
      fields: [],
      showPlateList: false,
    });
  });

  it('judges the slot by the nozzle that prints it', () => {
    setParams({ label: { plates: 'cells' } }, { gridUnitMm: 38.35 });
    expect(hook().current.state.fields).toHaveLength(2);
    expect(hook().current.state.problem).toBeUndefined();
    setNozzle(0.6);
    expect(hook().current.state).toMatchObject({ fields: [], showPlateList: false });
    expect(hook().current.state.problem).toBeTruthy();
  });
});
