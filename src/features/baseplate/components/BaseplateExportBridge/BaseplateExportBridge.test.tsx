import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BaseplateExportBridge } from './BaseplateExportBridge';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

describe('BaseplateExportBridge', () => {
  it('says the drawer carries over and places bins on click', () => {
    const onPlaceBins = vi.fn();
    render(<BaseplateExportBridge onPlaceBins={onPlaceBins} />);

    expect(screen.getByText('baseplate.exportBridge.message')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'baseplate.exportBridge.action' }));

    expect(onPlaceBins).toHaveBeenCalledTimes(1);
  });
});
