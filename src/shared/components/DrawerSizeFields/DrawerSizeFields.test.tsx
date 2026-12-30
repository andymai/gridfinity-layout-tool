import { describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { CONSTRAINTS } from '@/core/constants';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useHalfGridModeStore, useLayoutStore, useSettingsStore } from '@/core/store';
import { gridUnits, heightUnits } from '@/core/types';
import { useDrawerSettings } from '@/shared/hooks/useDrawerSettings';
import { layoutCommands } from '@/test/layoutCommands';
import { resetAllStores } from '@/test/testUtils';
import { DrawerSizeFields } from './DrawerSizeFields';

type Variant = 'desktop' | 'mobile';

function Panel({ variant }: { variant: Variant }) {
  return <DrawerSizeFields settings={useDrawerSettings()} variant={variant} />;
}

const drawer = () => useLayoutStore.getState().layout.drawer;
const field = (name: string) => screen.getByRole('spinbutton', { name });
const button = (name: string) => screen.getByRole('button', { name });
const labelled = (text: string) =>
  screen.getByText<HTMLLabelElement>(text, { selector: 'label' }).control;

const WIDTH = 'Drawer width in grid units';
const DEPTH = 'Drawer depth in grid units';
const HEIGHT = 'Drawer height (mm)';
const HEIGHT_LABEL: Record<Variant, string> = {
  desktop: 'Height (mm)',
  mobile: 'Drawer height (mm)',
};

beforeEach(() => {
  resetAllStores();
});

describe.each<Variant>(['desktop', 'mobile'])('DrawerSizeFields (%s)', (variant) => {
  it('ties each size label to its field', () => {
    render(<Panel variant={variant} />);

    expect(labelled('Width (u)')).toBe(field(WIDTH));
    expect(labelled('Depth (u)')).toBe(field(DEPTH));
    expect(labelled(HEIGHT_LABEL[variant])).toBe(field(HEIGHT));
  });

  it('gives the fields their limits and steps', () => {
    render(<Panel variant={variant} />);

    for (const name of [WIDTH, DEPTH]) {
      expect(field(name)).toHaveAttribute('min', '0.5');
      expect(field(name)).toHaveAttribute('max', String(CONSTRAINTS.GRID_MAX));
      expect(field(name)).toHaveAttribute('step', '1');
    }
    expect(field(HEIGHT)).toHaveAttribute('min', String(CONSTRAINTS.MIN_LAYER_HEIGHT * 7));
    expect(field(HEIGHT)).toHaveAttribute('max', String(CONSTRAINTS.GRID_MAX * 7));
    expect(field(HEIGHT)).toHaveAttribute('step', '7');
  });

  it('steps by half a unit in half-grid mode', () => {
    useHalfGridModeStore.setState({ halfGridMode: true });
    render(<Panel variant={variant} />);

    expect(field(WIDTH)).toHaveAttribute('step', '0.5');
    fireEvent.click(button(`Increase ${DEPTH}`));

    expect(drawer().depth).toBe(8.5);
  });

  it('disables the button that would pass a limit', () => {
    layoutCommands.updateDrawer({
      width: gridUnits(0.5),
      depth: gridUnits(CONSTRAINTS.GRID_MAX),
      height: heightUnits(CONSTRAINTS.GRID_MAX),
    });
    render(<Panel variant={variant} />);

    expect(button(`Decrease ${WIDTH}`)).toBeDisabled();
    expect(button(`Increase ${WIDTH}`)).toBeEnabled();
    expect(button(`Decrease ${DEPTH}`)).toBeEnabled();
    expect(button(`Increase ${DEPTH}`)).toBeDisabled();
    expect(button(`Decrease ${HEIGHT}`)).toBeEnabled();
    expect(button(`Increase ${HEIGHT}`)).toBeDisabled();
  });

  it.each([
    { unit: 'mm', label: 'Drawer height (mm)', typed: '7', smallest: 14 },
    { unit: 'in', label: 'Drawer height (in)', typed: '0.2', smallest: 0.551 },
  ] as const)('raises a typed height to the smallest one in $unit', (row) => {
    useSettingsStore.getState().updateSetting('measureUnit', row.unit);
    render(<Panel variant={variant} />);

    for (let attempt = 0; attempt < 2; attempt++) {
      fireEvent.change(field(row.label), { target: { value: row.typed } });
      fireEvent.keyDown(field(row.label), { key: 'Enter' });

      expect(field(row.label)).toHaveValue(row.smallest);
      expect(drawer().height).toBe(CONSTRAINTS.MIN_LAYER_HEIGHT);
      expect(button(`Decrease ${row.label}`)).toBeDisabled();
    }
  });

  it('takes a typed size, and a step of each field', () => {
    render(<Panel variant={variant} />);

    fireEvent.change(field(WIDTH), { target: { value: '7' } });
    fireEvent.blur(field(WIDTH));
    fireEvent.click(button(`Decrease ${DEPTH}`));
    fireEvent.change(field(HEIGHT), { target: { value: '70' } });
    fireEvent.blur(field(HEIGHT));

    expect(drawer()).toMatchObject({ width: 7, depth: 7, height: 10 });
  });

  it('shows the size in mm and offers to add the measured one', () => {
    render(<Panel variant={variant} />);

    expect(screen.getByText('Grid 420 × 336 mm')).toBeInTheDocument();
    expect(button("Add your drawer's measured size")).toBeInTheDocument();
  });

  it('turns half-grid mode on', () => {
    render(<Panel variant={variant} />);
    const toggle = screen.getByRole('switch', { name: 'Toggle half-grid mode' });
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);

    expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
    expect(toggle).toBeChecked();
  });

  it('asks for no side while both sizes are whole', () => {
    render(<Panel variant={variant} />);

    expect(screen.queryByText('Half-unit edge position')).not.toBeInTheDocument();
    for (const name of ['Left', 'Right', 'Bottom', 'Top']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('puts a half column on the side that is chosen, in one undo step', () => {
    layoutCommands.updateDrawer({ width: gridUnits(10.5) });
    render(<Panel variant={variant} />);
    expect(screen.getByText('Half-unit edge position')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Top' })).not.toBeInTheDocument();
    expect(button('Right')).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(button('Left'));

    expect(drawer().fractionalEdgeX).toBe('start');
    expect(button('Left')).toHaveAttribute('aria-pressed', 'true');

    act(() => useHistoryStore.getState().undo());
    expect(button('Right')).toHaveAttribute('aria-pressed', 'true');
    expect(drawer().width).toBe(10.5);
  });

  it('puts a half row on the side that is chosen', () => {
    layoutCommands.updateDrawer({ depth: gridUnits(8.5) });
    render(<Panel variant={variant} />);
    expect(screen.queryByRole('button', { name: 'Left' })).not.toBeInTheDocument();

    fireEvent.click(button('Bottom'));

    expect(drawer().fractionalEdgeY).toBe('start');
    expect(button('Bottom')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('DrawerSizeFields help targets', () => {
  const target = (container: HTMLElement, id: string) =>
    container.querySelector<HTMLElement>(`[data-help-target="${id}"]`);

  it('marks the size fields and the half-grid switch for help jumps on the desktop', () => {
    const { container } = render(<Panel variant="desktop" />);
    const sizes = target(container, 'drawer-size');
    const halfGrid = target(container, 'half-bin-mode');
    if (!sizes || !halfGrid) throw new Error('a help target is missing');

    expect(within(sizes).getAllByRole('spinbutton')).toEqual([
      field(WIDTH),
      field(DEPTH),
      field(HEIGHT),
    ]);
    expect(within(halfGrid).getByRole('switch')).toBeInTheDocument();
  });

  it('marks nothing on a phone, where the help jumps have no panel to open', () => {
    const { container } = render(<Panel variant="mobile" />);

    expect(container.querySelector('[data-help-target]')).toBeNull();
  });
});
