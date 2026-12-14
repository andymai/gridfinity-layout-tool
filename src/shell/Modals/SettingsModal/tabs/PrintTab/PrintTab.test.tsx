import type * as DesignSystem from '@/design-system';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { PrintTab } from './PrintTab';

const mockUpdateSetting = vi.hoisted(() => vi.fn());
const print = vi.hoisted(() => ({
  filamentCostPerKg: 25 as number | null,
  currency: 'EUR' as string | null,
  layerHeightMm: 0.2,
  infillPercent: 15,
  nozzleSizeMm: 0.4,
  maxPrintHeightMm: 250,
}));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('zustand/react/shallow', () => ({
  useShallow: (fn: unknown) => fn,
}));

vi.mock('@/core/store', () => ({
  useSettingsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      settings: {
        printSettings: { ...print },
      },
      updateSetting: mockUpdateSetting,
    }),
}));

vi.mock('@/design-system', async (importActual) => {
  const actual = await importActual<typeof DesignSystem>();
  return {
    ...actual,
    Stepper: ({
      'aria-label': ariaLabel,
      value,
      onChange,
      commitRetyped,
    }: {
      'aria-label': string;
      value: number;
      onChange: (next: number) => void;
      commitRetyped?: boolean;
    }) => (
      <input
        data-testid={`stepper-${ariaLabel}`}
        data-commit-retyped={String(commitRetyped ?? false)}
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    ),
  };
});

vi.mock('@/shared/hooks/useCostFormat', () => ({
  useCostFormat: () => ({
    currency: 'EUR',
    perKg: print.filamentCostPerKg ?? 18,
    sign: '€',
    format: (n: number) => `€${n}`,
  }),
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
  beforeEach(() => {
    mockUpdateSetting.mockClear();
    print.filamentCostPerKg = 25;
    print.currency = 'EUR';
  });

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

  it('saves a picked currency, with the typical price of the new one', () => {
    render(<PrintTab />);
    const field = screen.getByRole('combobox', { name: 'settings.currency' });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'JPY' } });
    fireEvent.click(screen.getByRole('option', { name: 'Japanese YenJPY' }));
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'printSettings',
      expect.objectContaining({ currency: 'JPY', filamentCostPerKg: null, infillPercent: 15 })
    );
  });

  it('keeps a typed price when the picked currency is the one it is in', () => {
    print.currency = null;
    render(<PrintTab />);
    const field = screen.getByRole('combobox', { name: 'settings.currency' });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'EUR' } });
    fireEvent.click(screen.getByRole('option', { name: 'EuroEUR' }));
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'printSettings',
      expect.objectContaining({ currency: 'EUR', filamentCostPerKg: 25 })
    );
  });

  it('sets a typed price back to the typical one when the reader picks their region', () => {
    render(<PrintTab />);
    fireEvent.focus(screen.getByRole('combobox', { name: 'settings.currency' }));
    fireEvent.click(screen.getByRole('option', { name: 'settings.currencyAuto' }));
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'printSettings',
      expect.objectContaining({ currency: null, filamentCostPerKg: null })
    );
  });

  it('lets the reader retype the typical price to keep it as their own', () => {
    const box = () => screen.getByRole('textbox', { name: 'settings.filamentCostPerKg' });
    print.filamentCostPerKg = null;
    const { unmount } = render(<PrintTab />);
    expect(box()).toHaveAttribute('data-commit-retyped', 'true');
    unmount();
    print.filamentCostPerKg = 25;
    render(<PrintTab />);
    expect(box()).toHaveAttribute('data-commit-retyped', 'false');
  });

  it('shows the typical price until the reader types one', () => {
    print.filamentCostPerKg = null;
    render(<PrintTab />);
    expect(screen.getByRole('textbox', { name: 'settings.filamentCostPerKg' })).toHaveValue('18');
  });

  it('keeps a typed price in the currency it was typed in', () => {
    print.filamentCostPerKg = null;
    print.currency = null;
    render(<PrintTab />);
    fireEvent.change(screen.getByRole('textbox', { name: 'settings.filamentCostPerKg' }), {
      target: { value: '31' },
    });
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'printSettings',
      expect.objectContaining({ filamentCostPerKg: 31, currency: 'EUR' })
    );
  });

  it('sets the build height in whole mm, within the limits that stacking reads', () => {
    render(<PrintTab />);
    const box = screen.getByRole('textbox', { name: 'baseplate.maxPrintHeight' });
    expect(box).toHaveValue('250');
    expect(screen.getByTestId('settings-row-baseplate.maxPrintHeight')).toHaveTextContent('mm');
    fireEvent.change(box, { target: { value: '180.4' } });
    expect(mockUpdateSetting).toHaveBeenLastCalledWith(
      'printSettings',
      expect.objectContaining({ maxPrintHeightMm: 180, nozzleSizeMm: 0.4 })
    );
    fireEvent.change(box, { target: { value: '5000' } });
    expect(mockUpdateSetting).toHaveBeenLastCalledWith(
      'printSettings',
      expect.objectContaining({ maxPrintHeightMm: 1000 })
    );
  });

  it('keeps the currency when another field changes', () => {
    print.currency = null;
    render(<PrintTab />);
    fireEvent.change(screen.getByRole('textbox', { name: 'settings.infillPercent' }), {
      target: { value: '20' },
    });
    expect(mockUpdateSetting).toHaveBeenCalledWith(
      'printSettings',
      expect.objectContaining({ infillPercent: 20, currency: null })
    );
  });
});
