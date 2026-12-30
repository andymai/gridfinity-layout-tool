import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DownloadButton } from './DownloadButton';

const props = {
  label: 'Download STL',
  canExport: true,
  isExporting: false,
  waiting: false,
  onDownload: vi.fn(),
};

describe('DownloadButton', () => {
  it('downloads, and stays at the lower edge on a solid ground', () => {
    render(<DownloadButton {...props} />);
    const button = screen.getByRole('button', { name: 'Download STL' });
    fireEvent.click(button);
    expect(props.onDownload).toHaveBeenCalledOnce();
    expect(button.parentElement).toHaveClass('bg-surface-secondary');
    expect(button.closest('.sticky')).toHaveClass('bottom-0');
  });

  it('waits for the model, then says that the download is there', () => {
    const { rerender } = render(<DownloadButton {...props} canExport={false} waiting />);
    expect(screen.getByRole('button', { name: 'Getting the 3D model ready...' })).toBeDisabled();
    rerender(<DownloadButton {...props} />);
    expect(screen.getByRole('button', { name: 'Download STL' })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Download STL');
  });
});
