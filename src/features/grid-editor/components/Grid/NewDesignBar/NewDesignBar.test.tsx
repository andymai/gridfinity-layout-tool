import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useInteractionStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { NewDesignBar } from '@/features/grid-editor/components/Grid/NewDesignBar/NewDesignBar';

describe('NewDesignBar', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('tells how to size the new bin', () => {
    render(<NewDesignBar />);
    expect(screen.getByRole('toolbar', { name: 'New design' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Drag over empty cells to size the new bin. Esc cancels.'
    );
  });

  it('disarms the draw on Cancel', () => {
    useInteractionStore.getState().armNewDesignDraw();
    render(<NewDesignBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(useInteractionStore.getState().newDesignDraw).toBe(false);
  });
});
