import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PrintListSummary } from '@/features/print-export';
import { useSettingsStore } from '@/core/store/settings';

describe('PrintListSummary', () => {
  const defaultProps = {
    totalBins: 10,
    totalPieces: 15,
    totalFilament: 25,
    totalCost: 3.75,
    totalPrintTimeHours: 8.5,
    spoolPercentage: 45,
    spoolEstimate: 0.5,
    hasAnySplits: true,
  };

  describe('bins still to print', () => {
    it('shows the count once some bins are printed', () => {
      render(<PrintListSummary {...defaultProps} binsToPrint={4} />);
      expect(screen.getByText('Still to print: 4')).toBeInTheDocument();
    });

    it('shows the count in compact mode', () => {
      render(<PrintListSummary {...defaultProps} binsToPrint={0} compact />);
      expect(screen.getByText('Still to print: 0')).toBeInTheDocument();
    });

    it('stays hidden while nothing is printed', () => {
      render(<PrintListSummary {...defaultProps} binsToPrint={10} />);
      expect(screen.queryByText(/Still to print/)).not.toBeInTheDocument();
    });
  });

  describe('desktop layout', () => {
    it('displays total bins count', () => {
      render(<PrintListSummary {...defaultProps} />);

      expect(screen.getByText(/10 bins/)).toBeInTheDocument();
    });

    it('displays pieces count when hasAnySplits is true', () => {
      render(<PrintListSummary {...defaultProps} />);

      expect(screen.getByText(/15 pcs/)).toBeInTheDocument();
    });

    it('hides pieces count when hasAnySplits is false', () => {
      render(<PrintListSummary {...defaultProps} hasAnySplits={false} />);

      expect(screen.queryByText(/pcs/)).not.toBeInTheDocument();
    });

    it('displays filament usage', () => {
      render(<PrintListSummary {...defaultProps} />);

      expect(screen.getByText(/~25m filament/)).toBeInTheDocument();
    });

    it('displays estimated cost', () => {
      render(<PrintListSummary {...defaultProps} />);

      expect(screen.getByText('$3.75')).toBeInTheDocument();
    });

    it('displays print time', () => {
      render(<PrintListSummary {...defaultProps} />);

      expect(screen.getByText(/~8h 30m/)).toBeInTheDocument();
    });

    it('says which settings the time is for', () => {
      const { settings, updateSetting } = useSettingsStore.getState();
      const print = settings.printSettings;
      updateSetting('printSettings', { ...print, layerHeightMm: 0.28, infillPercent: 40 });
      render(<PrintListSummary {...defaultProps} />);
      expect(screen.getByTitle(/0\.4mm nozzle, 0\.28mm layer height, 40% infill/)).toBeVisible();
      updateSetting('printSettings', print);
    });

    it('displays spool percentage when under 100%', () => {
      render(<PrintListSummary {...defaultProps} />);

      expect(screen.getByText('45%')).toBeInTheDocument();
    });

    it('displays spool count when over 100%', () => {
      render(<PrintListSummary {...defaultProps} spoolPercentage={250} spoolEstimate={2.5} />);

      expect(screen.getByText('2.5 spools')).toBeInTheDocument();
    });

    it('has tooltips with explanations', () => {
      const { container } = render(<PrintListSummary {...defaultProps} />);

      const filamentRow = container.querySelector('[title*="1.75mm PLA"]');
      expect(filamentRow).toBeInTheDocument();

      const costRow = container.querySelector('[title="Based on filament at $20.00 a kg"]');
      expect(costRow).toBeInTheDocument();
    });

    it('names the typical price of the currency until the reader types one', () => {
      const print = useSettingsStore.getState().settings.printSettings;
      useSettingsStore.setState((state) => ({
        settings: {
          ...state.settings,
          printSettings: { ...print, currency: 'JPY', filamentCostPerKg: null },
        },
      }));
      try {
        const { container } = render(<PrintListSummary {...defaultProps} />);
        expect(
          container.querySelector('[title="Based on filament at ¥3,200 a kg"]')
        ).toBeInTheDocument();
      } finally {
        useSettingsStore.setState((state) => ({
          settings: { ...state.settings, printSettings: print },
        }));
      }
    });

    it('writes the cost and its tooltip in the currency of the print settings', () => {
      const print = useSettingsStore.getState().settings.printSettings;
      useSettingsStore.setState((state) => ({
        settings: {
          ...state.settings,
          printSettings: { ...print, currency: 'EUR', filamentCostPerKg: 24 },
        },
      }));
      try {
        const { container } = render(<PrintListSummary {...defaultProps} />);
        expect(screen.getByText('€3.75')).toBeInTheDocument();
        expect(
          container.querySelector('[title="Based on filament at €24.00 a kg"]')
        ).toBeInTheDocument();
      } finally {
        useSettingsStore.setState((state) => ({
          settings: { ...state.settings, printSettings: print },
        }));
      }
    });

    it('renders progress bar for spool under 100%', () => {
      render(<PrintListSummary {...defaultProps} />);

      const progressBar = screen.getByRole('progressbar');
      expect(progressBar).toBeInTheDocument();
      expect(progressBar).toHaveAttribute('aria-valuenow', '45');
    });

    it('hides progress bar when spool over 100%', () => {
      render(<PrintListSummary {...defaultProps} spoolPercentage={150} spoolEstimate={1.5} />);

      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    });
  });

  describe('compact (mobile) layout', () => {
    it('displays bins and pieces in compact format', () => {
      render(<PrintListSummary {...defaultProps} compact />);

      expect(screen.getByText(/10 bins/)).toBeInTheDocument();
      expect(screen.getByText(/15 pcs/)).toBeInTheDocument();
    });

    it('displays primary stats prominently', () => {
      render(<PrintListSummary {...defaultProps} compact />);

      expect(screen.getByText(/~8h 30m/)).toBeInTheDocument();
      expect(screen.getByText('$3.75')).toBeInTheDocument();
    });

    it('displays filament in short format', () => {
      render(<PrintListSummary {...defaultProps} compact />);

      expect(screen.getByText(/~25m/)).toBeInTheDocument();
    });

    it('displays label plate count when present', () => {
      render(
        <PrintListSummary
          {...defaultProps}
          totalLabelPlates={5}
          labelPlateWidthSummary="3× 1U, 2× 2U"
          compact
        />
      );

      expect(screen.getByText(/Label plates: 5/)).toBeInTheDocument();
    });
  });

  describe('label plates line', () => {
    it('is hidden when no plates are needed', () => {
      render(<PrintListSummary {...defaultProps} />);

      expect(screen.queryByText(/Label plates/)).not.toBeInTheDocument();
    });

    it('shows the count with the width breakdown in the tooltip', () => {
      render(
        <PrintListSummary
          {...defaultProps}
          totalLabelPlates={12}
          labelPlateWidthSummary="8× 1U, 4× 2U"
        />
      );

      expect(screen.getByText(/Label plates: 12/)).toBeInTheDocument();
      expect(screen.getByTitle(/8× 1U, 4× 2U/)).toBeInTheDocument();
    });
  });

  describe('edge cases', () => {
    it('handles zero values', () => {
      render(
        <PrintListSummary
          {...defaultProps}
          totalBins={0}
          totalPieces={0}
          totalFilament={0}
          totalCost={0}
          totalPrintTimeHours={0}
          spoolPercentage={0}
        />
      );

      expect(screen.getByText(/0 bins/)).toBeInTheDocument();
      expect(screen.getByText(/~0m filament/)).toBeInTheDocument();
      expect(screen.getByText('$0.00')).toBeInTheDocument();
    });

    it('handles exactly 100% spool usage', () => {
      render(<PrintListSummary {...defaultProps} spoolPercentage={100} spoolEstimate={1} />);

      expect(screen.getByText('1 spool')).toBeInTheDocument();
    });

    it('handles fractional spool percentages', () => {
      render(<PrintListSummary {...defaultProps} spoolPercentage={175} spoolEstimate={1.8} />);

      expect(screen.getByText('1.8 spools')).toBeInTheDocument();
    });

    it('shows the spool estimate, not a count from the rounded percentage', () => {
      render(<PrintListSummary {...defaultProps} spoolPercentage={100} spoolEstimate={1.1} />);

      expect(screen.getByText('1.1 spools')).toBeInTheDocument();
    });

    it('drops the Spool label once the value names spools itself', () => {
      render(<PrintListSummary {...defaultProps} spoolPercentage={250} spoolEstimate={2.5} />);

      expect(screen.queryByText(/^Spool:?$/)).not.toBeInTheDocument();
    });

    it('keeps the Spool label beside a percentage', () => {
      render(<PrintListSummary {...defaultProps} spoolPercentage={45} />);

      expect(screen.getAllByText(/^Spool:?$/).length).toBeGreaterThan(0);
    });
  });
});
