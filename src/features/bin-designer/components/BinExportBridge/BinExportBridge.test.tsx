import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BinExportBridge } from '@/features/bin-designer/components/BinExportBridge';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('BinExportBridge', () => {
  it('offers the layout and places the bin on click', () => {
    const onPlaceBin = vi.fn();
    render(<BinExportBridge onPlaceBin={onPlaceBin} />);

    expect(screen.getByText('binDesigner.exportBridge.message')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'binDesigner.exportBridge.action' }));

    expect(onPlaceBin).toHaveBeenCalledTimes(1);
  });
});
