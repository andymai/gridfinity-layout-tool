import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LayoutConflictHost } from './LayoutConflictHost';
import { useLayoutConflictStore, useLayoutStore, useToastStore } from '@/core/store';
import { err, OK, storageUnavailable } from '@/core/result';
import { layoutId } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { resolveLayoutConflict } from '@/shared/hooks/openLayoutCatchUp';

vi.mock('@/shared/hooks/openLayoutCatchUp', () => ({
  resolveLayoutConflict: vi.fn(),
}));

const OPEN = layoutId('open-layout');

describe('LayoutConflictHost', () => {
  beforeEach(() => {
    resetAllStores();
    vi.mocked(resolveLayoutConflict).mockReset();
    useLayoutStore.setState({ activeLayoutId: OPEN });
  });

  it('shows nothing without a conflict, or for a layout that is not open', () => {
    const { rerender } = render(<LayoutConflictHost />);
    expect(screen.queryByText('This layout changed in another window')).not.toBeInTheDocument();

    useLayoutConflictStore.getState().raise(layoutId('closed-layout'));
    rerender(<LayoutConflictHost />);
    expect(screen.queryByText('This layout changed in another window')).not.toBeInTheDocument();
  });

  it('resolves the conflict with the choice and a translated snapshot label', async () => {
    vi.mocked(resolveLayoutConflict).mockResolvedValue(OK);
    useLayoutConflictStore.getState().raise(OPEN);
    render(<LayoutConflictHost />);

    fireEvent.click(screen.getByRole('button', { name: 'Keep my changes' }));

    await waitFor(() => {
      expect(resolveLayoutConflict).toHaveBeenCalledWith(
        'mine',
        'Not kept (changed in two windows)'
      );
    });
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('tells the user when the choice could not be carried out', async () => {
    vi.mocked(resolveLayoutConflict).mockResolvedValue(err(storageUnavailable('indexedDB')));
    useLayoutConflictStore.getState().raise(OPEN);
    render(<LayoutConflictHost />);

    fireEvent.click(screen.getByRole('button', { name: 'Use the other version' }));

    await waitFor(() => {
      expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual([
        'Could not save the version you did not keep. Try again.',
      ]);
    });
    expect(screen.getByRole('button', { name: 'Use the other version' })).toBeEnabled();
  });
});
