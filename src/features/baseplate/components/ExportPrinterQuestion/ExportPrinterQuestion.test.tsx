import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLayoutStore } from '@/core/store/layout';
import { resetAllStores } from '@/test/testUtils';
import { ExportPrinterQuestion } from '@/features/baseplate/components/ExportPrinterQuestion';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const question = (): HTMLElement | null =>
  screen.queryByRole('combobox', { name: 'baseplate.export.printerQuestion' });

describe('ExportPrinterQuestion', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
  });

  it('writes the bed of the chosen printer to the layout, and lets the person correct it', async () => {
    render(<ExportPrinterQuestion splitsAutomatically />);

    await userEvent.click(screen.getByText('baseplate.export.printerQuestion'));
    await userEvent.click(screen.getByRole('option', { name: /^Prusa MK4S/ }));
    expect(useLayoutStore.getState().layout).toMatchObject({
      printBedSize: 250,
      printBedDepth: 210,
    });

    await userEvent.clear(screen.getByRole('combobox'));
    await userEvent.click(screen.getByRole('option', { name: /^Prusa MINI\+/ }));
    expect(useLayoutStore.getState().layout.printBedSize).toBe(180);
    expect(useLayoutStore.getState().layout.printBedDepth ?? 180).toBe(180);
    expect(question()).toHaveValue('Prusa MINI+');
  });

  it('asks nothing while the plate does not split automatically', () => {
    render(<ExportPrinterQuestion splitsAutomatically={false} />);
    expect(question()).not.toBeInTheDocument();
  });
});
