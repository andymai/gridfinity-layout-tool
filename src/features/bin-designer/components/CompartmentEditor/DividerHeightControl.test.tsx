import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DividerHeightControl } from './DividerHeightControl';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { binDimensions } from '@/shared/utils/binDimensions';
import { calculateDividerHeight, resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { resetAllStores } from '@/test/testUtils';

// Derive the real "auto" (full interior) height from the defaults using the
// same helpers the component does, so the assertions actually pin the bound
// rather than passing against an arbitrarily large constant.
const FULL_HEIGHT = calculateDividerHeight(
  { height: 'auto' },
  binDimensions(DEFAULT_BIN_PARAMS).wallHeight,
  DEFAULT_BIN_PARAMS.base.stackingLip
);

describe('DividerHeightControl', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState(() => ({ params: DEFAULT_BIN_PARAMS }));
  });

  const dividerHeight = () => useDesignerStore.getState().params.compartments.dividerHeight;

  it('shows the auto label by default', () => {
    render(<DividerHeightControl />);
    expect(screen.getByText(/^Auto \(/)).toBeInTheDocument();
  });

  it('decrementing from auto produces a numeric partial height below full', async () => {
    render(<DividerHeightControl />);
    fireEvent.click(screen.getByRole('button', { name: /decrease|minus|−|-/i }));

    // Deferred commit flushes after an idle delay.
    await waitFor(() => expect(typeof dividerHeight()).toBe('number'));
    const h = dividerHeight() as number;
    expect(h).toBeLessThan(FULL_HEIGHT);
    expect(h).toBeGreaterThanOrEqual(2);
  });

  it('explains why auto is the ceiling on a lipped bin', () => {
    render(<DividerHeightControl />);
    expect(screen.getByText(/stacked bin's feet/)).toBeInTheDocument();
  });

  it('drops the explanation below auto and without a stacking lip', () => {
    useDesignerStore.getState().setCompartmentDividerHeight(10);
    const partial = render(<DividerHeightControl />);
    expect(screen.queryByText(/stacked bin's feet/)).not.toBeInTheDocument();
    partial.unmount();

    useDesignerStore.setState(() => ({
      params: { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } },
    }));
    render(<DividerHeightControl />);
    expect(screen.queryByText(/stacked bin's feet/)).not.toBeInTheDocument();
  });

  it('never commits a height taller than the auto (full interior) value', async () => {
    useDesignerStore.setState(() => ({
      params: { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false } },
    }));
    useDesignerStore.getState().setCompartmentDividerHeight(10);
    render(<DividerHeightControl />);
    const inc = screen.getByRole('button', { name: /increase|plus|\+/i });
    for (let i = 0; i < 100; i++) fireEvent.click(inc);

    await waitFor(() => expect(dividerHeight()).toBeUndefined());
  });

  it('divider height accepts a manual value above 15.5 mm with a stacking lip', () => {
    useDesignerStore.setState(() => ({
      params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3 },
    }));
    render(<DividerHeightControl />);
    fireEvent.click(screen.getByRole('switch', { name: 'Auto' }));

    const input = screen.getByRole('spinbutton');
    fireEvent.change(input, { target: { value: '15.7' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(dividerHeight()).toBe(15.7);
    expect(screen.getByRole('spinbutton')).toHaveValue(15.7);
  });

  it('clamps a typed height to the wall top on a lipped bin', () => {
    const params = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3 };
    useDesignerStore.setState(() => ({ params }));
    useDesignerStore.getState().setCompartmentDividerHeight(12);
    render(<DividerHeightControl />);

    const input = screen.getByRole('spinbutton');
    fireEvent.change(input, { target: { value: '40' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    const wallTop = binDimensions(params).wallHeight;
    const h = dividerHeight() as number;
    expect(h).toBeLessThanOrEqual(wallTop);
    expect(h).toBeGreaterThan(wallTop - 0.1);
  });

  it('divider height auto mode is unchanged', () => {
    const params = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3 };
    const auto = calculateDividerHeight(
      { height: 'auto' },
      binDimensions(params).wallHeight,
      params.base.stackingLip
    );
    useDesignerStore.setState(() => ({ params }));
    useDesignerStore.getState().setCompartmentDividerHeight(15.7);
    render(<DividerHeightControl />);

    fireEvent.click(screen.getByRole('switch', { name: 'Auto' }));

    expect(dividerHeight()).toBeUndefined();
    expect(screen.getByText(`Auto (${Math.round(auto * 10) / 10}mm)`)).toBeInTheDocument();
    expect(resolveCompartmentDividerHeight(undefined, auto, true)).toBe(auto);
  });
});
