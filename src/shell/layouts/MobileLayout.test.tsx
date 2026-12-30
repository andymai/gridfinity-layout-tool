import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useViewStore } from '@/core/store/view';
import { MobileLayout } from './MobileLayout';

vi.mock('./ShellGrid', () => ({ ShellGrid: () => <div data-testid="grid" /> }));
vi.mock('@/features/staging/components/Staging', () => ({ Staging: () => null }));
vi.mock('@/shell/layoutExport', () => ({
  LayoutExportDialog: () => <div role="dialog" aria-label="Layout export" />,
}));
vi.mock('@/shell/Mobile/MobileHelpModal', () => ({
  MobileHelpModal: () => {
    throw new Error('Failed to fetch dynamically imported module');
  },
}));

describe('MobileLayout', () => {
  beforeEach(() => {
    resetAllStores();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says that the help loads, stays up when it does not, and offers a reload', async () => {
    const setIsMobileHelpOpen = vi.fn();
    render(
      <MobileLayout isMobileHelpOpen setIsMobileHelpOpen={setIsMobileHelpOpen} saveStatus="idle" />
    );
    expect(screen.getByRole('status', { name: 'Loading help' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Reload' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(setIsMobileHelpOpen).toHaveBeenCalledExactlyOnceWith(false);
    expect(screen.getByTestId('grid')).toBeInTheDocument();
  });

  it('shows the export window of the layout', async () => {
    render(
      <MobileLayout isMobileHelpOpen={false} setIsMobileHelpOpen={vi.fn()} saveStatus="idle" />
    );
    act(() => useViewStore.getState().setLayoutExportOpen(true));
    expect(await screen.findByRole('dialog', { name: 'Layout export' })).toBeInTheDocument();
  });
});
