import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { createMeasureStore } from '@/shared/components/preview/measure/measureStore';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { PlateToolBar } from './PlateToolBar';

const button = (name: string) => screen.queryByRole('button', { name });
const names = () => screen.getAllByRole('button').map((b) => b.textContent);

function show(canPick = false, partSelected = false) {
  const measure = createMeasureStore();
  const onMeasure = vi.fn(() => measure.actions.setActive(true));
  render(<PlateToolBar {...{ measure, onMeasure, canPick, partSelected }} />);
  return { measure, onMeasure };
}

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  useAskAiEntry.setState({ ask: null });
});

describe('PlateToolBar', () => {
  it('selects only where a click finds a part', () => {
    show();
    expect(names()).toEqual(['Measure']);
  });

  it('lets go of the part with Select', () => {
    show(true);
    act(() => useBaseplatePageStore.getState().setSelectedPieceLabel('A1'));
    const select = screen.getByRole('button', { name: 'Select' });
    expect(select).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(select);
    expect(useBaseplatePageStore.getState().selectedPieceLabel).toBeNull();
  });

  it('makes room for the measurement, until it is done', () => {
    const { measure } = show(true);
    fireEvent.click(screen.getByRole('button', { name: 'Measure' }));
    expect(button('Select')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(measure.actions.now().active).toBe(false);
    expect(button('Select')).toBeInTheDocument();
  });

  it('opens Ask AI, where it is on', () => {
    show();
    const ask = vi.fn();
    act(() => useAskAiEntry.setState({ ask }));
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
    expect(ask).toHaveBeenCalledWith({ way: 'toolbar' });
  });
});
