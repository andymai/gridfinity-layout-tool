import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { resetAllStores } from '@/test/testUtils';
import { DesignerViewBar } from './DesignerViewBar';
import type { CanvasViewState } from './useCanvasViewState';

const VIEW = {
  activePreset: 'isometric',
  isStartingView: true,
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
  setLook: vi.fn(),
  supportsShown: true,
  toggleSupports: vi.fn(),
  separateLid: vi.fn(),
  separateFeet: vi.fn(),
  separateRest: vi.fn(),
} as unknown as CanvasViewState;

type Props = Parameters<typeof DesignerViewBar>[0];
const show = (over: Partial<Props> = {}) =>
  render(
    <DesignerViewBar
      view={VIEW}
      cutPanelShown={false}
      onCutPress={vi.fn()}
      isPreview={false}
      hasLid={false}
      hingeStopDeg={null}
      hasLooseFeet={false}
      hasLooseRest={false}
      hasTray={false}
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
    show({ view: { ...VIEW, isStartingView: false } });
    expect(button('Reset view')).toBeInTheDocument();
  });

  it('takes apart what comes apart', () => {
    show({ hasLid: true, hasLooseFeet: true, hasLooseRest: true });
    const menu = open('Take apart');
    expect(menu.getAllByRole('slider')).toHaveLength(3);
    expect(menu.getByText('30 mm')).toBeInTheDocument();
    expect(menu.queryByRole('radiogroup')).toBeNull();
  });

  it('hides one loose part and keeps the others', () => {
    show({ hasLid: true, hasLooseFeet: true });
    const menu = open('Take apart');
    fireEvent.click(menu.getByRole('button', { name: 'Lid: Hide' }));
    fireEvent.click(menu.getByRole('button', { name: 'Feet: Hide' }));
    fireEvent.click(menu.getByRole('button', { name: 'Lid: Show' }));
    expect(useDesignerStore.getState().ui.hiddenParts).toEqual(['feet']);
  });

  it('hides a tray, which moves along with the lid', () => {
    show({ hasLid: true, hasTray: true });
    const menu = open('Take apart');
    expect(menu.getAllByRole('slider')).toHaveLength(1);
    fireEvent.click(menu.getByRole('button', { name: 'Sliding tray: Hide' }));
    expect(useDesignerStore.getState().ui.hiddenParts).toEqual(['tray']);
  });

  it('hides nothing in a proposed design', () => {
    show({ hasLid: true, hasTray: true, isPreview: true });
    const menu = open('Take apart');
    expect(menu.queryByRole('button', { name: 'Lid: Hide' })).toBeNull();
    expect(menu.queryByText('Sliding tray')).toBeNull();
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

  it('checks for supports where it can, and says when loose parts are left out', () => {
    const { unmount } = show();
    expect(open('Display').queryByRole('switch')).toBeNull();
    unmount();
    const supports = { color: '#ef4444', result: 'none', hasLooseParts: true } as const;
    show({ supports });
    const menu = open('Display');
    expect(menu.getByText(/Loose parts/)).toBeInTheDocument();
    fireEvent.click(menu.getByRole('switch', { name: 'Areas that may need supports' }));
    expect(VIEW.toggleSupports).toHaveBeenCalledOnce();
  });

  it('lists the features of a bin, where it is given them', () => {
    const { unmount } = show();
    expect(button('Bin features')).toBeNull();
    unmount();
    const onEndTool = vi.fn();
    show({ features: { onEndTool } });
    fireEvent.click(open('Bin features').getByRole('button', { name: 'Stacking lip' }));
    expect(useDesignerStore.getState().ui.selectedPartKey).toBe('lip');
    expect(onEndTool).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'Bin features' })).toBeInTheDocument();
  });

  it('leaves the colors of a proposed design alone', () => {
    const { unmount } = show();
    expect(open('Display').getAllByRole('option').length).toBeGreaterThan(5);
    unmount();
    show({ isPreview: true });
    expect(open('Display').queryAllByRole('option')).toHaveLength(0);
  });
});
