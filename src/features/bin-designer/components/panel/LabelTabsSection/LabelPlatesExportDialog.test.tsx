import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LabelPlatesExportDialog } from '@/features/bin-designer/components/panel/LabelTabsSection/LabelPlatesExportDialog';
import { resetAllStores } from '@/test/testUtils';

const onDownload = vi.fn();
const onDownloadAnyway = vi.fn();

function renderDialog(props: { meshFault: boolean; isExporting?: boolean }): void {
  render(
    <LabelPlatesExportDialog
      open
      onClose={vi.fn()}
      activeFormat="stl"
      fileNameConfig={{ style: 'descriptive', customName: '', format: 'stl' }}
      onFileNameConfigChange={vi.fn()}
      baseName="label-plates"
      canExport
      isExporting={false}
      onDownload={onDownload}
      onDownloadAnyway={onDownloadAnyway}
      {...props}
    />
  );
}

describe('LabelPlatesExportDialog', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('shows no warning for plates without a fault', () => {
    renderDialog({ meshFault: false });
    expect(screen.getByRole('button', { name: 'Download STL' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('warns of a fault, and downloads the plates anyway', async () => {
    renderDialog({ meshFault: true });
    expect(screen.getByRole('alert')).toHaveTextContent(/^The shape of a label plate has a fault/);

    await userEvent.click(screen.getByRole('button', { name: 'Download anyway' }));
    expect(onDownloadAnyway).toHaveBeenCalledOnce();
    expect(onDownload).not.toHaveBeenCalled();
  });

  it('accepts no fault during an export', () => {
    renderDialog({ meshFault: true, isExporting: true });
    expect(screen.getByRole('button', { name: 'Download anyway' })).toBeDisabled();
  });
});
