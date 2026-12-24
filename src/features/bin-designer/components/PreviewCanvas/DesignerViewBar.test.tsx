import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { resetAllStores } from '@/test/testUtils';
import { DesignerViewBar } from './DesignerViewBar';
import type { CanvasViewState } from './useCanvasViewState';

const VIEW = {
  activePreset: 'isometric',
  projection: 'perspective',
  xray: false,
  wireframe: false,
  cutView: NO_CUT,
  lidOffsetMm: 30,
  feetOffsetMm: 0,
  restOffsetMm: 0,
  setCameraPreset: vi.fn(),
  turnToSide: vi.fn(),
  fitView: vi.fn(),
  resetView: vi.fn(),
  toggleProjection: vi.fn(),
  pressCut: vi.fn(),
  setLook: vi.fn(),
  separateLid: vi.fn(),
  separateFeet: vi.fn(),
  separateRest: vi.fn(),
} as unknown as CanvasViewState;

type Props = Parameters<typeof DesignerViewBar>[0];
const show = (over: Partial<Props> = {}) =>
  render(
    <DesignerViewBar
      view={VIEW}
      isPreview={false}
      hasLid={false}
      hingeStopDeg={null}
      hasLooseFeet={false}
      hasLooseRest={false}
      isSplit={false}
      offersSizes
      {...over}
    />
  );
const button = (name: string) => screen.queryByRole('button', { name });
function open(name: string) {
  const el = button(name);
  if (!el) throw new Error(`no button ${name}`);
  fireEvent.click(el);
  return within(screen.getByRole('dialog', { name }));
}

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
});

describe('DesignerViewBar', () => {
  it('offers to reset the view once it differs from the first one', () => {
    const { unmount } = show();
    expect(button('Reset view')).toBeNull();
    unmount();
    const turned = show({ view: { ...VIEW, activePreset: null } });
    expect(button('Reset view')).toBeInTheDocument();
    turned.unmount();
    show({ view: { ...VIEW, cutView: { ...NO_CUT, on: true } } });
    expect(button('Reset view')).toBeInTheDocument();
  });

  it('takes apart what comes apart', () => {
    show({ hasLid: true, hasLooseFeet: true, hasLooseRest: true });
    const menu = open('Take apart');
    expect(menu.getAllByRole('slider')).toHaveLength(3);
    expect(menu.getByText('30 mm')).toBeInTheDocument();
    expect(menu.queryByRole('radiogroup')).toBeNull();
  });

  it('opens a hinged lid by its angle, up to its stop', () => {
    show({ hasLid: true, hingeStopDeg: 110 });
    const slider = open('Take apart').getByRole('slider');
    expect(slider).toHaveAttribute('max', '110');
    expect(slider).toHaveAttribute('aria-valuetext', '30°');
  });

  it('spreads the pieces of a bin that is too big for the bed', () => {
    show({ isSplit: true });
    fireEvent.click(open('Take apart').getByRole('radio', { name: 'Apart' }));
    expect(useDesignerStore.getState().ui.splitViewMode).toBe('exploded');
  });

  it('has the sizes only of a bin with compartments', () => {
    const { unmount } = show();
    expect(open('Display').queryByRole('switch')).toBeNull();
    unmount();
    const { params } = useDesignerStore.getState();
    act(() =>
      useDesignerStore.setState({
        params: {
          ...params,
          compartments: { ...params.compartments, cols: 2, rows: 1, cells: [0, 1] },
        },
      })
    );
    show();
    fireEvent.click(open('Display').getByRole('switch', { name: 'Compartment sizes' }));
    expect(useDesignerStore.getState().ui.showAllCompartmentSizes).toBe(true);
  });

  it('leaves the colors of a proposed design alone', () => {
    const { unmount } = show();
    expect(open('Display').getAllByRole('option').length).toBeGreaterThan(5);
    unmount();
    show({ isPreview: true });
    expect(open('Display').queryAllByRole('option')).toHaveLength(0);
  });
});
