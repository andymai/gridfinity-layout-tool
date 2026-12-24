import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import type { MeasurePoint } from '../measure3d';
import { createMeasureStore, useMeasureControl } from '../measureStore';
import { MeasureOverlay } from './MeasureOverlay';

const device = vi.hoisted(() => ({ current: { isMobile: false, isTouchDevice: false } }));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));
vi.mock('@/shared/hooks/useResponsive', () => ({ useResponsive: () => device.current }));

const A: MeasurePoint = { x: 0, y: 0, z: 0, kind: 'vertex' };
const B: MeasurePoint = { x: 3, y: 4, z: 0, kind: 'vertex' };

let store = createMeasureStore();
const measure = () => store.actions.now();

function Overlay() {
  return <MeasureOverlay measure={useMeasureControl(store)} />;
}

describe('MeasureOverlay', () => {
  beforeEach(() => {
    store = createMeasureStore();
    device.current = { isMobile: false, isTouchDevice: false };
  });

  it('stays out of the way while the tool is off', () => {
    const { container } = render(<Overlay />);
    expect(container).toBeEmptyDOMElement();
  });

  it('prompts for the first pick before anything is placed', () => {
    store.actions.setActive(true);
    render(<Overlay />);
    expect(screen.getByText(/measure.hintFirst/)).toBeInTheDocument();
  });

  it('offers what the device can do, where there is room', () => {
    store.actions.setActive(true);
    const { rerender } = render(<Overlay />);
    expect(screen.getByText(/hintFirst .*hintShift/)).toBeInTheDocument();

    device.current = { isMobile: false, isTouchDevice: true };
    rerender(<Overlay />);
    expect(screen.queryByText(/hintShift/)).not.toBeInTheDocument();
    act(() => store.actions.addPoint(A));
    expect(screen.getByText(/hintSecond .*hintOrbit/)).toBeInTheDocument();

    device.current = { isMobile: true, isTouchDevice: true };
    rerender(<Overlay />);
    expect(screen.getByText(/hintSecond$/)).toBeInTheDocument();
  });

  it('swaps the hint for a readout once both points are placed', () => {
    // The value itself is `measureBetween`'s job and is tested there; what
    // matters here is that the banner stops prompting and starts reporting.
    store.actions.setActive(true);
    store.actions.setPoints([A, B]);
    render(<Overlay />);

    expect(screen.getByText('binDesigner.measure.distanceValue')).toBeInTheDocument();
    expect(screen.queryByText(/measure.hintFirst/)).not.toBeInTheDocument();
  });

  it('reports a thickness rather than a distance in thickness mode', () => {
    store.actions.setActive(true);
    store.actions.setMode('thickness');
    store.actions.setPoints([A, B]);
    render(<Overlay />);

    expect(screen.getByText('binDesigner.measure.thicknessValue')).toBeInTheDocument();
    // Per-axis deltas describe a span between two picks, not a wall.
    expect(screen.queryByText('binDesigner.measure.deltas')).not.toBeInTheDocument();
  });

  it('switches mode and drops the points with it', () => {
    // A thickness pair is two faces of one wall; a point pair is two picks the
    // user chose. Carrying one into the other would show a stale number.
    store.actions.setActive(true);
    store.actions.setPoints([A, B]);
    render(<Overlay />);

    fireEvent.click(screen.getByRole('button', { name: 'binDesigner.measure.modeThickness' }));

    expect(measure().mode).toBe('thickness');
    expect(measure().points).toHaveLength(0);
  });

  it('clears the measurement without leaving the tool', () => {
    store.actions.setActive(true);
    store.actions.setPoints([A, B]);
    render(<Overlay />);

    fireEvent.click(screen.getByText('binDesigner.measure.clear'));

    expect(measure().points).toHaveLength(0);
    expect(measure().active).toBe(true);
  });

  it('exits the tool from the close control', () => {
    store.actions.setActive(true);
    render(<Overlay />);

    fireEvent.click(screen.getByRole('button', { name: 'binDesigner.measure.exit' }));

    expect(measure().active).toBe(false);
  });
});
