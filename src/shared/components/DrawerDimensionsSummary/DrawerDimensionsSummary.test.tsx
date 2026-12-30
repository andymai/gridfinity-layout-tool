import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { gridUnits } from '@/core/types';
import { useSettingsStore } from '@/core/store';
import { DrawerDimensionsSummary } from './DrawerDimensionsSummary';

describe('DrawerDimensionsSummary', () => {
  const defaultProps = {
    measuredMm: undefined,
    gridWidthMm: 420,
    gridDepthMm: 336,
    gridHeightMm: 84,
    minMm: 1,
    maxMm: 5000,
    minHeightMm: 7,
    maxHeightMm: 350,
    onCommit: vi.fn(),
    suggestion: null,
    noFit: null,
    onAcceptSuggestion: vi.fn(),
    onDismissSuggestion: vi.fn(),
    onClearMeasurement: vi.fn(),
    ceiling: null,
    plateFillsGap: false,
    fitFillsGap: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useSettingsStore.getState().updateSetting('measureUnit', 'mm');
  });

  it('labels a size with no measurement behind it as the grid, and offers to add one', () => {
    render(<DrawerDimensionsSummary {...defaultProps} />);

    expect(screen.getByText('Grid 420 × 336 mm')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: "Add your drawer's measured size" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Edit measured drawer dimensions/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/free/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear measurement' })).not.toBeInTheDocument();
  });

  it('returns to the prompt when adding a measurement is cancelled', () => {
    render(<DrawerDimensionsSummary {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: "Add your drawer's measured size" }));

    fireEvent.keyDown(screen.getByLabelText('Measured width (mm)'), { key: 'Escape' });

    expect(defaultProps.onCommit).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: "Add your drawer's measured size" })
    ).toBeInTheDocument();
  });

  it('shows the measured size, the grid fit, and per-axis free space', () => {
    render(
      <DrawerDimensionsSummary
        {...defaultProps}
        measuredMm={{ width: 450, depth: 380, height: 90 }}
      />
    );

    expect(
      screen.getByRole('button', { name: /^Edit measured drawer dimensions/ })
    ).toHaveTextContent(/450\s*×\s*380\s*×\s*90\s*mm/);
    expect(screen.getByText('Grid 420 × 336 mm · 30 × 44 mm free')).toBeInTheDocument();
  });

  it('says that the baseplate fills the gap, in place of the free space', () => {
    render(
      <DrawerDimensionsSummary
        {...defaultProps}
        measuredMm={{ width: 430, depth: 345 }}
        plateFillsGap
      />
    );

    expect(screen.getByText('Grid 420 × 336 mm')).toBeInTheDocument();
    expect(screen.getByText('The baseplate fills the 10 × 9 mm gap.')).toBeInTheDocument();
    expect(screen.queryByText(/free/)).not.toBeInTheDocument();
  });

  it('says in the card that the baseplate will fill what the fit leaves', () => {
    render(
      <DrawerDimensionsSummary
        {...defaultProps}
        measuredMm={{ width: 500, depth: 345 }}
        suggestion={{
          width: gridUnits(11.5),
          depth: gridUnits(8),
          slackWidthMm: 17,
          slackDepthMm: 9,
          isHalf: true,
        }}
        fitFillsGap
      />
    );

    expect(screen.getByText('The baseplate fills the rest.')).toBeInTheDocument();
    expect(screen.queryByText(/^Leaves/)).not.toBeInTheDocument();
  });

  it('warns when the grid exceeds the measured drawer', () => {
    render(<DrawerDimensionsSummary {...defaultProps} measuredMm={{ width: 400, depth: 380 }} />);

    expect(screen.getByText('Grid exceeds your measured drawer by 20 × 0 mm')).toBeInTheDocument();
    expect(screen.queryByText(/free/)).not.toBeInTheDocument();
  });

  it('names the smallest grid in place of the overflow when no grid fits', () => {
    render(
      <DrawerDimensionsSummary
        {...defaultProps}
        measuredMm={{ width: 20, depth: 300 }}
        noFit={{ minWidthMm: 21, minDepthMm: 21 }}
      />
    );

    expect(
      screen.getByText('No grid fits your drawer. The smallest grid is 21 × 21 mm.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/Grid exceeds/)).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('commits typed mm, dropping the seeded height the user never edited', () => {
    render(<DrawerDimensionsSummary {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: "Add your drawer's measured size" }));

    fireEvent.change(screen.getByLabelText('Measured width (mm)'), { target: { value: '450' } });
    fireEvent.change(screen.getByLabelText('Measured depth (mm)'), { target: { value: '380' } });
    fireEvent.keyDown(screen.getByLabelText('Measured depth (mm)'), { key: 'Enter' });

    expect(defaultProps.onCommit).toHaveBeenCalledWith(450, 380, undefined);
  });

  it('commits an edited height as measured', () => {
    render(<DrawerDimensionsSummary {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: "Add your drawer's measured size" }));

    fireEvent.change(screen.getByLabelText('Measured height (mm)'), { target: { value: '90' } });
    fireEvent.keyDown(screen.getByLabelText('Measured height (mm)'), { key: 'Enter' });

    expect(defaultProps.onCommit).toHaveBeenCalledWith(420, 336, 90);
  });

  it('keeps an existing measured height on an unchanged commit', () => {
    render(
      <DrawerDimensionsSummary
        {...defaultProps}
        measuredMm={{ width: 450, depth: 380, height: 90 }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Edit measured drawer dimensions/ }));

    fireEvent.change(screen.getByLabelText('Measured width (mm)'), { target: { value: '460' } });
    fireEvent.keyDown(screen.getByLabelText('Measured width (mm)'), { key: 'Enter' });

    expect(defaultProps.onCommit).toHaveBeenCalledWith(460, 380, 90);
  });

  it('fires onClearMeasurement from the clear button', () => {
    render(<DrawerDimensionsSummary {...defaultProps} measuredMm={{ width: 450, depth: 380 }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear measurement' }));

    expect(defaultProps.onClearMeasurement).toHaveBeenCalledTimes(1);
  });

  it('renders a half-unit fit suggestion with accept and dismiss actions', () => {
    render(
      <DrawerDimensionsSummary
        {...defaultProps}
        measuredMm={{ width: 450, depth: 380 }}
        suggestion={{
          width: gridUnits(10.5),
          depth: gridUnits(9),
          slackWidthMm: 9,
          slackDepthMm: 2,
          isHalf: true,
        }}
      />
    );

    expect(screen.getByText('10.5 × 9 units fits your drawer')).toBeInTheDocument();
    expect(screen.getByText('Leaves 9 × 2 mm free.')).toBeInTheDocument();
    // Half-unit fits warn that accepting turns half-grid on.
    expect(screen.getByText('Turns on half-grid mode.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fit grid' }));
    expect(defaultProps.onAcceptSuggestion).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss suggestion' }));
    expect(defaultProps.onDismissSuggestion).toHaveBeenCalledTimes(1);
  });

  it('omits the half-grid note for a whole-unit fit', () => {
    render(
      <DrawerDimensionsSummary
        {...defaultProps}
        measuredMm={{ width: 450, depth: 380 }}
        suggestion={{
          width: gridUnits(10),
          depth: gridUnits(9),
          slackWidthMm: 30,
          slackDepthMm: 2,
          isHalf: false,
        }}
      />
    );

    expect(screen.getByText('10 × 9 units fits your drawer')).toBeInTheDocument();
    expect(screen.queryByText('Turns on half-grid mode.')).not.toBeInTheDocument();
  });

  it('does not render a suggestion box when there is none', () => {
    render(<DrawerDimensionsSummary {...defaultProps} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  describe('drawer ceiling', () => {
    const ceiling = (over: { fits: boolean; slackMm: number }) => ({
      ceilingMm: 55,
      tallestMm: 55 - over.slackMm,
      slackMm: over.slackMm,
      fits: over.fits,
      overflowing: [],
    });

    it('leaves a height that nobody measured out of the size', () => {
      render(<DrawerDimensionsSummary {...defaultProps} measuredMm={{ width: 450, depth: 380 }} />);
      const size = screen.getByRole('button', { name: /^Edit measured drawer dimensions/ });
      expect(size).toHaveTextContent(/^450\s*×\s*380\s*mm$/);

      fireEvent.click(size);
      expect(screen.getByLabelText('Measured height (mm)')).toBeInTheDocument();
    });

    it('prompts for a height measurement when the drawer is measured without one', () => {
      render(
        <DrawerDimensionsSummary
          {...defaultProps}
          measuredMm={{ width: 450, depth: 380 }}
          ceiling={null}
        />
      );
      expect(
        screen.getByText('Add a height measurement to check the lid closes')
      ).toBeInTheDocument();
    });

    it('leaves the height prompt to the add-measurement prompt when nothing is measured', () => {
      render(<DrawerDimensionsSummary {...defaultProps} ceiling={null} />);
      expect(
        screen.queryByText('Add a height measurement to check the lid closes')
      ).not.toBeInTheDocument();
    });

    it('makes no fit claim for an empty layout', () => {
      render(
        <DrawerDimensionsSummary
          {...defaultProps}
          ceiling={{ ceilingMm: 55, tallestMm: 0, slackMm: 55, fits: true, overflowing: [] }}
        />
      );
      expect(screen.queryByText(/Tallest stack fits/)).not.toBeInTheDocument();
      expect(
        screen.queryByText('Add a height measurement to check the lid closes')
      ).not.toBeInTheDocument();
    });

    it('reports the spare headroom when the layout fits', () => {
      render(
        <DrawerDimensionsSummary
          {...defaultProps}
          ceiling={ceiling({ fits: true, slackMm: 8.7 })}
        />
      );
      expect(screen.getByText('Tallest stack fits, 8.7 mm to spare')).toBeInTheDocument();
    });

    it('reports no negative headroom inside the fit tolerance', () => {
      useSettingsStore.getState().updateSetting('measureUnit', 'in');
      render(
        <DrawerDimensionsSummary
          {...defaultProps}
          ceiling={ceiling({ fits: true, slackMm: -0.03 })}
        />
      );
      expect(screen.getByText('Tallest stack fits, 0 in to spare')).toBeInTheDocument();
    });

    // The reported failure: the app says the drawer is full, the print is proud
    // of it by the stacking lip, and the lid does not close.
    it('warns with the overshoot when the layout stands proud', () => {
      render(
        <DrawerDimensionsSummary
          {...defaultProps}
          ceiling={ceiling({ fits: false, slackMm: -4.25 })}
        />
      );
      expect(
        screen.getByText('Tallest stack stands 4.25 mm above your measured drawer')
      ).toBeInTheDocument();
    });
  });

  describe('in centimeters and inches', () => {
    it('shows the grid, the measurement and the free space in centimeters', () => {
      useSettingsStore.getState().updateSetting('measureUnit', 'cm');
      render(
        <DrawerDimensionsSummary
          {...defaultProps}
          measuredMm={{ width: 430, depth: 350, height: 84 }}
        />
      );
      expect(screen.getByText('Grid 42 × 33.6 cm · 1 × 1.4 cm free')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /^Edit measured drawer dimensions/ })
      ).toHaveTextContent(/43\s*×\s*35\s*×\s*8\.4\s*cm/);
    });

    it('keeps a small overflow in inches from rounding to zero', () => {
      useSettingsStore.getState().updateSetting('measureUnit', 'in');
      render(
        <DrawerDimensionsSummary {...defaultProps} measuredMm={{ width: 419.9128, depth: 336 }} />
      );
      expect(
        screen.getByText(/Grid exceeds your measured drawer by 0\.003 × 0 in/)
      ).toBeInTheDocument();
    });

    it('commits a size typed in centimeters as millimeters', () => {
      useSettingsStore.getState().updateSetting('measureUnit', 'cm');
      render(<DrawerDimensionsSummary {...defaultProps} measuredMm={{ width: 430, depth: 350 }} />);
      fireEvent.click(screen.getByRole('button', { name: /^Edit measured drawer dimensions/ }));
      const width = screen.getByLabelText('Measured width (cm)');
      fireEvent.change(width, { target: { value: '45' } });
      fireEvent.keyDown(width, { key: 'Enter' });
      expect(defaultProps.onCommit).toHaveBeenCalledWith(450, 350, undefined);
    });

    it('sets the measure unit when a unit is picked while editing', () => {
      render(<DrawerDimensionsSummary {...defaultProps} measuredMm={{ width: 430, depth: 350 }} />);
      fireEvent.click(screen.getByRole('button', { name: /^Edit measured drawer dimensions/ }));

      fireEvent.click(screen.getByRole('radio', { name: 'in' }));

      expect(useSettingsStore.getState().settings.measureUnit).toBe('in');
      expect(screen.getByLabelText('Measured width (in)')).toHaveValue(16.929);
    });
  });
});
