import type * as DesignSystem from '@/design-system';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PrintTab } from './PrintTab';

const mockUpdateSetting = vi.hoisted(() => vi.fn());

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('zustand/react/shallow', () => ({
  useShallow: (fn: unknown) => fn,
}));

vi.mock('@/core/store', () => ({
  useSettingsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      settings: {
        printSettings: {
          filamentCostPerKg: 20,
          currency: 'EUR',
          layerHeightMm: 0.2,
          infillPercent: 15,
          nozzleSizeMm: 0.4,
        },
      },
      updateSetting: mockUpdateSetting,
    }),
}));

vi.mock('@/design-system', async (importActual) => {
  const actual = await importActual<typeof DesignSystem>();
  return {
    ...actual,
    Stepper: ({ 'aria-label': ariaLabel }: { 'aria-label': string }) => (
      <div data-testid={`stepper-${ariaLabel}`}>{ariaLabel}</div>
    ),
  };
});

vi.mock('@/shared/hooks/useCostFormat', () => ({
  useCostFormat: () => ({ currency: 'EUR', sign: '€', format: (n: number) => `€${n}` }),
}));

vi.mock('@/shared/components/SettingsRow', () => ({
  SettingsRow: ({
    label,
    unit,
    children,
  }: {
    label: string;
    unit?: string;
    children: React.ReactNode;
  }) => (
    <div data-testid={`settings-row-${label}`}>
      {children}
      {unit}
    </div>
  ),
}));

describe('PrintTab', () => {
  it('renders the print estimates heading', () => {
    render(<PrintTab />);
    expect(screen.getByText('settings.printEstimates')).toBeInTheDocument();
  });

  it('renders a stepper for cost, layer height, infill, and nozzle', () => {
    render(<PrintTab />);
    expect(screen.getByTestId('stepper-settings.filamentCostPerKg')).toBeInTheDocument();
    expect(screen.getByTestId('stepper-settings.printLayerHeight')).toBeInTheDocument();
    expect(screen.getByTestId('stepper-settings.infillPercent')).toBeInTheDocument();
    expect(screen.getByTestId('stepper-settings.nozzleSize')).toBeInTheDocument();
  });

  it('shows the currency first, and the cost per kg in its sign', () => {
    render(<PrintTab />);
    expect(screen.getByRole('combobox', { name: 'settings.currency' })).toHaveValue('Euro (EUR)');
    expect(screen.getByTestId('settings-row-settings.filamentCostPerKg')).toHaveTextContent('€/kg');
  });

  it('saves a picked currency with the other print settings', () => {
    render(<PrintTab />);
    const field = screen.getByRole('combobox', { name: 'settings.currency' });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'JPY' } });
    fireEvent.click(screen.getByRole('option', { name: 'Japanese YenJPY' }));
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'printSettings',
      expect.objectContaining({ currency: 'JPY', filamentCostPerKg: 20 })
    );
  });
});
