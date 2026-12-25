import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FILAMENT_COLORS } from '@/core/constants';
import { useSettingsStore } from '@/core/store';
import { NO_CUT } from '@/shared/components/preview/cutView/cutViewState';
import { resetAllStores } from '@/test/testUtils';
import { useShownPlateParams } from '../../hooks/useShownPlateParams';
import { selectedPart, useBaseplatePageStore } from '../../store/baseplatePageStore';
import { PlateViewBar } from './PlateViewBar';
import type { BaseplateViewState } from './useBaseplateViewState';

const VIEW = {
  activePreset: 'top',
  isStartingView: true,
  projection: 'perspective',
  xray: false,
  wireframe: false,
  cutView: NO_CUT,
  setCameraPreset: vi.fn(),
  turnToSide: vi.fn(),
  fitView: vi.fn(),
  resetView: vi.fn(),
  toggleProjection: vi.fn(),
  setLook: vi.fn(),
} as unknown as BaseplateViewState;

const onCutPress = vi.fn();
type Props = Parameters<typeof PlateViewBar>[0];
const show = (over: Partial<Props> = {}) =>
  render(
    <PlateViewBar
      view={VIEW}
      cutPanelShown={false}
      onCutPress={onCutPress}
      isSplit={false}
      {...over}
    />
  );
const button = (name: string) => screen.queryByRole('button', { name });
function open(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  return within(screen.getByRole('dialog', { name }));
}

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  vi.clearAllMocks();
});

describe('PlateViewBar', () => {
  it('offers to reset the view once it differs from the first one', () => {
    const { unmount } = show();
    expect(button('Reset view')).toBeNull();
    unmount();
    show({ view: { ...VIEW, isStartingView: false } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }));
    expect(VIEW.resetView).toHaveBeenCalledOnce();
  });

  it('hands the cut to the page, which also knows of the measurement', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Cut view' }));
    expect(onCutPress).toHaveBeenCalledOnce();
  });

  it('has nothing to take apart on a plate of one piece', () => {
    show();
    expect(button('Take apart')).toBeNull();
  });

  it('spreads the pieces of a plate that is too big for the bed', () => {
    show({ isSplit: true });
    fireEvent.click(open('Take apart').getByRole('radio', { name: 'Apart' }));
    expect(useBaseplatePageStore.getState().splitViewMode).toBe('exploded');
  });

  it('pulls a stack apart', () => {
    const onSeparate = vi.fn();
    show({ stack: { mm: 12, onSeparate, towers: [{ copies: 1 }, { copies: 2 }] } });
    const menu = open('Take apart');
    expect(menu.getByText('Vertical stack')).toBeInTheDocument();
    expect(menu.getByText('12 mm')).toBeInTheDocument();
    expect(menu.queryByRole('radiogroup')).toBeNull();
    fireEvent.change(menu.getByRole('slider'), { target: { value: '30' } });
    expect(onSeparate).toHaveBeenCalledWith(30);
  });

  it('has nothing to pull apart where every plate prints alone', () => {
    show({ stack: { mm: 0, onSeparate: vi.fn(), towers: [{ copies: 1 }, { copies: 1 }] } });
    expect(button('Take apart')).toBeNull();
  });

  it("has the list of features only for settings that are the plate's own", () => {
    const { unmount } = show();
    expect(button('Plate features')).toBeNull();
    unmount();
    const { result } = renderHook(useShownPlateParams);
    const features = { params: result.current, lightsParts: true, measuring: false };
    show({ features: { ...features, onEndTool: vi.fn() } });
    fireEvent.click(open('Plate features').getByRole('button', { name: 'Grid' }));
    expect(selectedPart(useBaseplatePageStore.getState())).toBe('grid');
  });

  it('saves the filament color', () => {
    show();
    const colors = open('Display').getByRole('listbox', { name: 'Filament color' });
    fireEvent.click(within(colors).getAllByRole('option')[1]);
    expect(useSettingsStore.getState().settings.baseplateFilamentColor).toBe(
      FILAMENT_COLORS[1].color
    );
  });
});
