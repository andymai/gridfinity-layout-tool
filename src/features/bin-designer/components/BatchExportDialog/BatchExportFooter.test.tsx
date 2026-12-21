import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Dialog } from '@/design-system';
import { BatchExportFooter } from './BatchExportFooter';

function show(progress: { done: number; total: number; fraction: number } | null) {
  const handlers = { onCancel: vi.fn(), onClose: vi.fn(), onExport: vi.fn() };
  render(
    <Dialog.Root open onClose={vi.fn()}>
      <BatchExportFooter
        format="3mf"
        progress={progress}
        status="About 20 s, 4 MB"
        warns={false}
        ended={false}
        disabled={false}
        {...handlers}
      />
    </Dialog.Root>
  );
  return handlers;
}

describe('BatchExportFooter', () => {
  it('gives the estimate before an export, and starts it', () => {
    const { onExport, onClose } = show(null);
    expect(screen.getByText('About 20 s, 4 MB')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download 3MF' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onExport).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('counts the models while it runs, and Cancel stops it', () => {
    const { onCancel, onClose } = show({ done: 2, total: 5, fraction: 0.4 });
    expect(screen.getByText('2 of 5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });
});
