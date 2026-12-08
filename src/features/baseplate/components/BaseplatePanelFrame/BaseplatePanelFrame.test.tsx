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
});
