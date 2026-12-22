import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FitCheckButton } from '@/features/baseplate/components/BaseplatePanel/FitCheckButton';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const downloadSample = vi.fn().mockResolvedValue(true);
let available = true;
let canExport = true;

vi.mock('@/features/baseplate/hooks/useFitCheckExport', () => ({
  FIT_CHECK_BASE_NAME: 'baseplate-fit-check',
  useFitCheckExport: () => ({ isExporting: false, canExport, available, downloadSample }),
}));

describe('FitCheckButton', () => {
  beforeEach(() => {
    resetAllStores();
    downloadSample.mockClear();
    available = true;
    canExport = true;
  });

  it('downloads the fit check with the default name from the dialog', async () => {
    render(<FitCheckButton />);
    fireEvent.click(screen.getByRole('button', { name: 'baseplate.fitCheck.button' }));
    expect(screen.getByText('baseplate.fitCheck.dialogTitle')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'export.downloadFormat' }));

    await waitFor(() => expect(downloadSample).toHaveBeenCalledWith('stl', 'baseplate-fit-check'));
  });

  it('shows the .zip name that an STL fit check downloads as', () => {
    render(<FitCheckButton />);
    fireEvent.click(screen.getByRole('button', { name: 'baseplate.fitCheck.button' }));
    expect(screen.getByText('.zip')).toBeInTheDocument();
    expect(screen.queryByText('.stl')).toBeNull();
  });

  it('is hidden when the drawer is under 2 cells in both directions', () => {
    available = false;
    render(<FitCheckButton />);
    expect(screen.queryByRole('button', { name: 'baseplate.fitCheck.button' })).toBeNull();
  });

  it('disables the trigger while the engine is not ready', () => {
    canExport = false;
    render(<FitCheckButton />);
    expect(screen.getByRole('button', { name: 'baseplate.fitCheck.button' })).toBeDisabled();
  });
});
