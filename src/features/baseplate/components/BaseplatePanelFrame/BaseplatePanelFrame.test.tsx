import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useViewStore } from '@/core/store/view';
import { resetAllStores } from '@/test/testUtils';
import { BaseplatePanelFrame } from './BaseplatePanelFrame';

beforeEach(() => {
  localStorage.clear();
  resetAllStores();
});

describe('BaseplatePanelFrame', () => {
  it('shows the settings in a column that the reader can resize', () => {
    render(
      <BaseplatePanelFrame>
        <button type="button">Grid size</button>
      </BaseplatePanelFrame>
    );
    expect(screen.getByRole('button', { name: 'Grid size' })).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'Resize panel' })).toHaveAttribute(
      'aria-valuenow',
      '288'
    );
    expect(screen.queryByRole('button', { name: 'Expand panel' })).not.toBeInTheDocument();
  });

  it('shows a rail while a dock needs the room, and the reader can bring the settings back', () => {
    render(
      <BaseplatePanelFrame>
        <button type="button">Grid size</button>
      </BaseplatePanelFrame>
    );
    act(() => useViewStore.getState().setLeftPanelYielded(true));
    expect(screen.queryByRole('button', { name: 'Grid size' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand panel' }));
    expect(screen.getByRole('button', { name: 'Grid size' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse panel' }));
    expect(screen.queryByRole('button', { name: 'Grid size' })).not.toBeInTheDocument();
    act(() => useViewStore.getState().setLeftPanelYielded(false));
    expect(screen.getByRole('button', { name: 'Grid size' })).toBeInTheDocument();
  });

  it('narrows to the room that a dock leaves, and goes back to the width that the reader chose', () => {
    localStorage.setItem('gridfinity-baseplate-panel-width', '400');
    render(
      <BaseplatePanelFrame>
        <button type="button">Grid size</button>
      </BaseplatePanelFrame>
    );
    const separator = screen.getByRole('separator', { name: 'Resize panel' });
    expect(separator).toHaveAttribute('aria-valuenow', '400');
    act(() => useViewStore.getState().setLeftPanelRoom(320));
    expect(separator).toHaveAttribute('aria-valuenow', '320');
    expect(separator).toHaveAttribute('aria-valuemax', '320');
    act(() => useViewStore.getState().setLeftPanelRoom(null));
    expect(separator).toHaveAttribute('aria-valuenow', '400');
    expect(separator).toHaveAttribute('aria-valuemax', '420');
  });

  it('shows at the room of a dock that is open when the frame first shows, and keeps the saved width', () => {
    localStorage.setItem('gridfinity-baseplate-panel-width', '400');
    useViewStore.getState().setLeftPanelRoom(320);
    render(
      <BaseplatePanelFrame>
        <button type="button">Grid size</button>
      </BaseplatePanelFrame>
    );
    const separator = screen.getByRole('separator', { name: 'Resize panel' });
    expect(separator).toHaveAttribute('aria-valuenow', '320');
    act(() => useViewStore.getState().setLeftPanelRoom(null));
    expect(separator).toHaveAttribute('aria-valuenow', '400');
  });

  it('comes back from its rail when Help points at one of its controls', () => {
    render(
      <BaseplatePanelFrame>
        <button type="button">Grid size</button>
      </BaseplatePanelFrame>
    );
    act(() => useViewStore.getState().setLeftPanelYielded(true));
    expect(screen.queryByRole('button', { name: 'Grid size' })).not.toBeInTheDocument();
    act(() => {
      window.dispatchEvent(new CustomEvent('help-jump:any', { detail: { controlId: 'grid' } }));
    });
    expect(screen.getByRole('button', { name: 'Grid size' })).toBeInTheDocument();
    expect(useViewStore.getState().leftPanelPeek).toBe(true);
    act(() => {
      window.dispatchEvent(new CustomEvent('help-jump:any', { detail: { controlId: 'grid' } }));
    });
    expect(useViewStore.getState().leftPanelPeek).toBe(true);
  });
});
