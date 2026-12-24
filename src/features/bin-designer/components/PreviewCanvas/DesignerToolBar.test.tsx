import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { resetAllStores } from '@/test/testUtils';
import { DesignerToolBar } from './DesignerToolBar';

const store = () => useDesignerStore.getState();
const names = () =>
  screen.getAllByRole('button').map((el) => el.textContent || el.getAttribute('aria-label'));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const inColor = () => act(() => store().updateFeatureColors({ enabled: true }));

beforeEach(() => {
  resetAllStores();
  useDesignerStore.setState(useDesignerStore.getInitialState());
  useAskAiEntry.setState({ ask: null });
});

describe('DesignerToolBar', () => {
  it('has only the tools that this bin can use', () => {
    const { rerender } = render(<DesignerToolBar hasParts={false} />);
    expect(names()).toEqual(['Measure']);
    inColor();
    act(() => useAskAiEntry.setState({ ask: vi.fn() }));
    rerender(<DesignerToolBar hasParts />);
    expect(names()).toEqual(['Select', 'Measure', 'Recolor', 'Ask AI']);
  });

  it('lets go of the selected part with Select', () => {
    act(() => store().setSelectedPartKey('wall:front'));
    render(<DesignerToolBar hasParts />);
    press('Select');
    expect(store().ui.selectedPartKey).toBeNull();
  });

  it('opens Ask AI', () => {
    const ask = vi.fn();
    useAskAiEntry.setState({ ask });
    render(<DesignerToolBar hasParts />);
    press('Ask AI');
    expect(ask).toHaveBeenCalledWith({ way: 'toolbar' });
  });

  it('shows the measure tool in place of the tools until it is done', () => {
    render(<DesignerToolBar hasParts />);
    press('Measure');
    expect(store().ui.measure.active).toBe(true);
    expect(screen.queryByRole('button', { name: 'Select' })).toBeNull();
    press('Done');
    expect(store().ui.measure.active).toBe(false);
    expect(screen.getByRole('button', { name: 'Select' })).toBeInTheDocument();
  });

  it('recolors, or swaps two colors', () => {
    inColor();
    render(<DesignerToolBar hasParts />);
    press('Recolor');
    expect(store().ui.colorTool).toBe('eyedropper');
    expect(screen.getByText('Click any zone in the preview to change its color')).toBeVisible();
    press('Swap two colors');
    expect(store().ui.colorTool).toBe('swap-pick-first');
    expect(screen.queryByRole('button', { name: 'Swap two colors' })).toBeNull();
    press('Done');
    expect(store().ui.colorTool).toBeNull();
  });

  it('goes back to the tools when the bin has one color again', () => {
    inColor();
    render(<DesignerToolBar hasParts />);
    press('Recolor');
    act(() => store().updateFeatureColors({ enabled: false }));
    expect(names()).toEqual(['Select', 'Measure']);
  });
});
