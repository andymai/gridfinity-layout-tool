import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useToastStore } from '@/core/store/toast';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { compartmentCavityExact } from '@/features/bin-designer/utils/compartmentDimensions';
import { dividedInterior } from '@/shared/utils/compartmentCavities';
import { compartmentSizeTable } from '@/features/bin-designer/utils/compartmentSizePlan';
import type { BinParams, CompartmentConfig } from '@/features/bin-designer/types';
import {
  EXACT_SIZES_TARGET,
  exactSizeTarget,
} from '@/features/bin-designer/search/controlAvailability';
import { jumpToHelpTarget } from '@/shared/help/helpJumpDispatcher';
import { CompartmentExactSizes } from './CompartmentExactSizes';

const grid = (
  cols: number,
  rows = 1,
  extra: Partial<CompartmentConfig> = {}
): CompartmentConfig => ({
  ...DEFAULT_BIN_PARAMS.compartments,
  cols,
  rows,
  cells: Array.from({ length: cols * rows }, (_, i) => i),
  ...extra,
});

function open(patch: Partial<BinParams>): void {
  useDesignerStore.setState({
    params: { ...DEFAULT_BIN_PARAMS, width: 5, depth: 2, height: 6, ...patch },
  });
  render(<CompartmentExactSizes />);
  fireEvent.click(screen.getByRole('button', { name: 'Exact sizes' }));
}

const column = (n: number): HTMLElement =>
  screen.getByRole('spinbutton', { name: `Column ${n} width (mm)` });

function type(field: HTMLElement, value: string): void {
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

const widths = (): readonly number[] =>
  compartmentSizeTable(useDesignerStore.getState().params)?.columns ?? [];
const compartments = (): CompartmentConfig => useDesignerStore.getState().params.compartments;
const click = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};

describe('CompartmentExactSizes', () => {
  beforeEach(() => {
    resetAllStores();
    useToastStore.setState({ toasts: [] });
  });

  it.each([[['15', '7', '20']], [['20', '20']]])(
    'takes %j one after the other, and the last column takes the rest',
    (typed) => {
      open({ compartments: grid(typed.length + 1) });
      typed.forEach((value, i) => type(column(i + 1), value));
      typed.forEach((value, i) => expect(widths()[i]).toBeCloseTo(Number(value), 2));
      expect(widths()).toHaveLength(typed.length + 1);
      expect(useDesignerStore.getState().ui.interiorCard).toBe('bento');
    }
  );

  it('writes one undo step for each size, and none for the size it already has', () => {
    open({ compartments: grid(3) });
    const before = compartments();
    type(column(1), '20');
    const sized = compartments();
    type(column(1), '20');
    expect(compartments()).toBe(sized);
    useDesignerStore.getState().undo();
    expect(compartments()).toEqual(before);
  });

  it('refuses a size that leaves no room, and says how large it can be', () => {
    open({ compartments: grid(3) });
    const before = compartments();
    type(column(1), '500');
    expect(compartments()).toBe(before);
    const alert = screen.getByRole('alert');
    const max = Number(/at most ([\d.]+) mm/.exec(alert.textContent)?.[1]);
    expect(column(1)).toHaveValue(500);
    expect(column(1)).toBeInvalid();
    expect(column(1)).toHaveAccessibleDescription(alert.textContent);

    type(column(1), String(max));
    expect(widths()[0]).toBeCloseTo(max, 2);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says how small a compartment can be', () => {
    open({ compartments: grid(2) });
    type(column(1), '2');
    expect(screen.getByRole('alert')).toHaveTextContent('A compartment is at least 5 mm.');
  });

  it('drops a refused entry on Escape', () => {
    open({ compartments: grid(2) });
    type(column(1), '2');
    fireEvent.keyDown(column(1), { key: 'Escape' });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(column(1)).toHaveValue(Number(widths()[0].toFixed(2)));
  });

  it('lets another column take the rest', () => {
    open({ compartments: grid(3) });
    click('Column 1 takes the rest');
    type(column(3), '30');
    type(column(2), '12');
    expect(widths()[2]).toBeCloseTo(30, 2);
    expect(widths()[1]).toBeCloseTo(12, 2);
  });

  it('adds a column out of the rest, and keeps the typed sizes', () => {
    open({ compartments: grid(2) });
    type(column(1), '20');
    click('Add column');
    expect(widths()).toHaveLength(3);
    expect(widths()[0]).toBeCloseTo(20, 2);
    expect(widths()[1]).toBeCloseTo(widths()[2], 2);
  });

  it('keeps each label, color and floor with its compartment when a column goes', () => {
    open({
      compartments: grid(3, 1, {
        compartmentTexts: ['a', 'b', 'c'],
        compartmentColors: [null, null, '#ff0000'],
        floorRaises: [null, 4],
      }),
    });
    click('Remove column 1');
    expect(compartments().compartmentTexts).toEqual(['b', 'c']);
    expect(compartments().compartmentColors).toEqual([null, '#ff0000']);
    expect(compartments().floorRaises).toEqual([4, null]);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('removes a column after an undo took away the one that had the rest', () => {
    open({ compartments: grid(2) });
    click('Add column');
    click('Column 3 takes the rest');
    act(() => useDesignerStore.getState().undo());
    click('Remove column 1');
    expect(widths()).toHaveLength(1);
  });

  it('clears the reason when the refused column takes the rest', () => {
    open({ compartments: grid(2) });
    type(column(1), '2');
    click('Column 1 takes the rest');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('moves full-width captions with their rows, in the same undo step', () => {
    const label = {
      ...DEFAULT_BIN_PARAMS.label,
      enabled: true,
      span: true,
      rowTexts: ['Front', 'Back'],
    };
    open({ compartments: grid(1, 2), label });
    click('Remove row 1');
    expect(useDesignerStore.getState().params.label.rowTexts).toEqual(['Back']);
    expect(useToastStore.getState().toasts).toHaveLength(1);
    useDesignerStore.getState().undo();
    expect(useDesignerStore.getState().params.label.rowTexts).toEqual(['Front', 'Back']);
  });

  it('offers no sizes for an angled divider, which a size would straighten', () => {
    const angled = { compartmentA: 0, compartmentB: 1, offsetStart: -5, offsetEnd: 5 };
    open({ compartments: grid(2, 1, { dividerOverrides: [angled] }) });
    expect(screen.getByText(/^Merged or tilted compartments/)).toBeInTheDocument();
  });

  it('sets the depth of a row and keeps the columns', () => {
    open({ compartments: grid(2, 2) });
    type(column(1), '20');
    type(screen.getByRole('spinbutton', { name: 'Row 1 depth (mm)' }), '25');
    const table = compartmentSizeTable(useDesignerStore.getState().params);
    expect(table?.columns[0]).toBeCloseTo(20, 2);
    expect(table?.rows[0]).toBeCloseTo(25, 2);
  });

  it('explains why merged compartments have no sizes', () => {
    open({ compartments: grid(2, 2, { cells: [0, 0, 1, 2] }) });
    expect(screen.getByText(/^Merged or tilted compartments/)).toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).toBeNull();
  });

  it('is jumped to with the keyboard on the first size that can be typed', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const show = (compartments: CompartmentConfig) => {
      useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 5, compartments } });
      return render(<CompartmentExactSizes />);
    };
    const jump = () =>
      act(() => {
        void jumpToHelpTarget({ surface: 'binDesigner', controlId: EXACT_SIZES_TARGET });
      });
    const { unmount } = show(grid(3));
    jump();
    await waitFor(() => expect(column(1)).toHaveFocus());
    unmount();
    show(grid(2, 2, { cells: [0, 0, 1, 2] }));
    jump();
    await waitFor(() =>
      expect(document.activeElement).toHaveTextContent(/^Merged or tilted compartments/)
    );
  });

  it('is jumped to at one size, which then no longer takes the rest', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 5, compartments: grid(3) },
    });
    render(<CompartmentExactSizes />);
    const before = compartments();
    const jump = (index: number, focus = true) =>
      act(() => {
        const controlId = exactSizeTarget('columns', index);
        void jumpToHelpTarget({ surface: 'binDesigner', controlId }, { focus });
      });
    // Only to look at: the last column still takes the rest.
    jump(2, false);
    expect(screen.queryByRole('spinbutton', { name: 'Column 3 width (mm)' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Exact sizes' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    jump(1);
    await waitFor(() => expect(column(2)).toHaveFocus());
    jump(2);
    await waitFor(() => expect(column(3)).toHaveFocus());
    expect(screen.queryByRole('spinbutton', { name: 'Column 2 width (mm)' })).toBeNull();
    expect(compartments()).toBe(before);
    type(column(3), '30');
    expect(widths()[2]).toBeCloseTo(30, 2);
  });

  describe('with merged compartments and a part selected in the 3D view', () => {
    const select = (key: string, more: Partial<BinParams> = {}): void => {
      Element.prototype.scrollIntoView = vi.fn();
      const compartments = grid(3, 2, { cells: [0, 1, 2, 0, 3, 4] });
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 5, compartments, ...more },
      });
      useDesignerStore.getState().setSelectedPartKey(key);
      render(<CompartmentExactSizes />);
      act(() => {
        void jumpToHelpTarget({ surface: 'binDesigner', controlId: EXACT_SIZES_TARGET });
      });
    };
    const field = (name: string) => screen.queryByRole('spinbutton', { name });

    it('types the size that moves a divider', async () => {
      select('divider:y:2:0');
      await waitFor(() => expect(field('Width (mm)')).toHaveFocus());
      expect(field('Depth (mm)')).toBeNull();
      expect(screen.getByText('Compartment 4')).toBeInTheDocument();
      fireEvent.change(field('Width (mm)') as HTMLElement, { target: { value: '30' } });
      fireEvent.blur(field('Width (mm)') as HTMLElement);
      const { compartments: moved } = useDesignerStore.getState().params;
      const cavity = compartmentCavityExact(
        moved,
        1,
        dividedInterior(useDesignerStore.getState().params)
      );
      expect(cavity?.width).toBeCloseTo(30, 1);
      expect(moved.dividerOverrides).toHaveLength(1);
    });

    it('says that label tabs keep a depth as it is', async () => {
      select('compartment:1', { label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } });
      await waitFor(() => expect(field('Width (mm)')).toHaveFocus());
      expect(field('Depth (mm)')).toBeDisabled();
      expect(screen.getByText(/^Label tabs need even rows/)).toBeInTheDocument();
    });

    it('says why a size cannot change', async () => {
      select('divider:y:1:0');
      const note = /The width can't change here/;
      await waitFor(() => expect(document.activeElement).toHaveTextContent(note));
      expect(field('Width (mm)')).toBeDisabled();
    });
  });

  it('shows nothing where the bin has no fixed dividers', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, style: 'slotted' } });
    const { container } = render(<CompartmentExactSizes />);
    expect(container).toBeEmptyDOMElement();
  });
});
