import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_UI_STATE } from '@/features/bin-designer/constants/defaults';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { compartmentCavityExact } from '@/features/bin-designer/utils/compartmentDimensions';
import { createUniformGrid } from '@/features/bin-designer/utils/compartments';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { resetAllStores } from '@/test/testUtils';
import { useCompartmentPicker } from './useCompartmentPicker';

function grid(cols: number, rows: number): void {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, compartments: createUniformGrid(cols, rows, 1.2) },
    ui: { ...DEFAULT_UI_STATE },
  });
}

/** The middle of a compartment's opening, in the cavity frame. */
function middleOf(id: number) {
  const { params } = useDesignerStore.getState();
  const c = compartmentCavityExact(params.compartments, id, dividedInterior(params));
  return { x: ((c?.xMin ?? 0) + (c?.xMax ?? 0)) / 2, y: ((c?.yMin ?? 0) + (c?.yMax ?? 0)) / 2 };
}

const ui = () => useDesignerStore.getState().ui;

describe('useCompartmentPicker', () => {
  beforeEach(() => {
    resetAllStores();
    grid(2, 2);
  });

  it('lays its plane over the openings, and none for a one-compartment bin', () => {
    const { result } = renderHook(() => useCompartmentPicker());
    const { innerW, innerD } = cutoutInterior(useDesignerStore.getState().params);
    expect(result.current.plane).toMatchObject({ width: innerW, depth: innerD });

    grid(1, 1);
    const one = renderHook(() => useCompartmentPicker());
    expect(one.result.current.plane).toBeNull();
  });

  it('lays its plane over the interior as built, which an overhang widens and moves', () => {
    useDesignerStore.setState((st) => ({
      params: { ...st.params, overhang: { ...st.params.overhang, right: 10 } },
    }));
    const { result } = renderHook(() => useCompartmentPicker());
    const interior = cutoutInterior(useDesignerStore.getState().params);
    expect(result.current.plane).toMatchObject({
      width: interior.innerW,
      depth: interior.innerD,
      x: interior.offsetX,
      y: interior.offsetY,
    });
  });

  it('shows the compartment under the pointer, and nothing once it leaves', () => {
    const { result } = renderHook(() => useCompartmentPicker());
    act(() => result.current.move(middleOf(3)));
    expect(ui().hoveredCompartmentId).toBe(3);
    act(() => result.current.leave());
    expect(ui().hoveredCompartmentId).toBeNull();
  });

  it('pins on a click, moves the pin on another, and lets it go on the same one', () => {
    const { result } = renderHook(() => useCompartmentPicker());
    act(() => result.current.click(middleOf(1)));
    expect(ui().pinnedCompartmentId).toBe(1);
    act(() => result.current.click(middleOf(2)));
    expect(ui().pinnedCompartmentId).toBe(2);
    act(() => result.current.click(middleOf(2)));
    expect(ui().pinnedCompartmentId).toBeNull();
  });

  it('takes a drag that orbits the view for no click', () => {
    const { result } = renderHook(() => useCompartmentPicker());
    act(() => result.current.click({ ...middleOf(1), delta: 30 }));
    expect(ui().pinnedCompartmentId).toBeNull();
  });

  it('lets a pin go when the grid changes', () => {
    const { result } = renderHook(() => useCompartmentPicker());
    act(() => result.current.click(middleOf(1)));
    act(() => useDesignerStore.getState().setCompartmentGrid(3, 2));
    expect(ui().pinnedCompartmentCells).not.toBe(
      useDesignerStore.getState().params.compartments.cells
    );
    // A click on the new grid pins at once, rather than letting the old pin go.
    act(() => result.current.click(middleOf(1)));
    expect(ui().pinnedCompartmentId).toBe(1);
    expect(ui().pinnedCompartmentCells).toBe(useDesignerStore.getState().params.compartments.cells);
  });

  it('lets a pin go on Esc', () => {
    const { result } = renderHook(() => useCompartmentPicker());
    act(() => result.current.click(middleOf(1)));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(ui().pinnedCompartmentId).toBeNull();
  });
});
