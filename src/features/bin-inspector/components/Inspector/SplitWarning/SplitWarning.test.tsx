import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { SplitWarning } from '@/features/bin-inspector';

afterEach(() => {
  useAskAiEntry.setState({ ask: null });
});

describe('SplitWarning', () => {
  const defaultProps = {
    binWidth: 2,
    binDepth: 2,
    maxGridUnits: { width: 6, depth: 6 },
    gridUnitMm: 42,
    gridUnitMmY: 42,
    printBedSize: 256,
    printBedDepth: 256,
  };

  describe('when bin fits print bed', () => {
    it('shows success state', () => {
      render(<SplitWarning {...defaultProps} />);

      expect(screen.getByText(/fits print bed/)).toBeInTheDocument();
    });

    // The limit is in grid units, the same unit as the bin size it sits beside.
    it('states the largest bin the bed takes in grid units, not millimeters', () => {
      render(<SplitWarning {...defaultProps} />);

      expect(screen.getByText('2×2 fits print bed (max 6×6 units)')).toBeInTheDocument();
    });

    it('states each axis of the limit on a rectangular bed', () => {
      render(<SplitWarning {...defaultProps} maxGridUnits={{ width: 6, depth: 5 }} />);

      expect(screen.getByText('2×2 fits print bed (max 6×5 units)')).toBeInTheDocument();
    });

    it('shows success checkmark icon', () => {
      const { container } = render(<SplitWarning {...defaultProps} />);

      // Check for success-colored SVG
      const svg = container.querySelector('svg.text-success');
      expect(svg).toBeInTheDocument();
    });

    it('says when the fit relies on lying the bin diagonally', () => {
      render(
        <SplitWarning
          {...defaultProps}
          binWidth={1.5}
          binDepth={7}
          maxGridUnits={{ width: 1.5, depth: 7, diagonal: true }}
        />
      );

      expect(screen.getByText('1.5×7 fits print bed laid diagonally')).toBeInTheDocument();
    });
  });

  describe('when bin exceeds print bed', () => {
    const oversizedProps = {
      ...defaultProps,
      binWidth: 8,
      binDepth: 4,
    };

    it('shows warning state', () => {
      render(<SplitWarning {...oversizedProps} />);

      expect(screen.getByText('Oversized for print bed')).toBeInTheDocument();
    });

    it('takes the sizes to Ask AI from the full warning, not from the fit line', () => {
      const ask = vi.fn();
      useAskAiEntry.setState({ ask });
      const { rerender } = render(<SplitWarning {...defaultProps} />);
      expect(screen.queryByRole('button', { name: 'Ask AI' })).not.toBeInTheDocument();
      rerender(<SplitWarning {...oversizedProps} />);
      fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
      expect(ask).toHaveBeenCalledWith({
        way: 'warning',
        text: 'My bin is 336 × 168 mm and my print bed is 256 × 256 mm. What are my options to print it?',
      });
    });

    it('calculates pieces correctly for width overflow', () => {
      render(<SplitWarning {...oversizedProps} compact />);

      // 8 width / 6 max = 2 pieces wide, 4 depth / 6 max = 1 piece deep
      // Total: 2 * 1 = 2 pieces
      expect(screen.getByText('2 pieces needed')).toBeInTheDocument();
    });

    it('calculates pieces correctly for both dimensions overflow', () => {
      render(<SplitWarning {...defaultProps} binWidth={12} binDepth={10} compact />);

      // 12 width / 6 max = 2 pieces wide, 10 depth / 6 max = 2 pieces deep
      // Total: 2 * 2 = 4 pieces
      expect(screen.getByText('4 pieces needed')).toBeInTheDocument();
    });

    it('counts the pieces the capacity carries when its design cuts along grid lines', () => {
      // A hollow 9-wide bin on a 4.5-unit chunk: grid lines take three pieces.
      render(
        <SplitWarning
          {...defaultProps}
          binWidth={9}
          binDepth={1}
          maxGridUnits={{ width: 4.5, depth: 4.5, pieces: { widths: [3, 3, 3], depths: [1] } }}
          compact
        />
      );
      expect(screen.getByText('3 pieces needed')).toBeInTheDocument();
    });

    it('shows max piece size info', () => {
      render(<SplitWarning {...oversizedProps} />);

      // The message now contains the full explanation
      expect(screen.getByText(/doesn't fit your .*print bed/)).toBeInTheDocument();
    });

    it('renders print bed indicator with correct title', () => {
      const { container } = render(<SplitWarning {...oversizedProps} />);

      const indicator = container.querySelector('[title*="Print bed"]');
      expect(indicator).toBeInTheDocument();
      expect(indicator?.getAttribute('title')).toContain('256×256mm');
    });
  });

  describe('when the design turns splitting off', () => {
    const keptWholeProps = {
      ...defaultProps,
      binWidth: 8,
      binDepth: 4,
      maxGridUnits: { width: 8, depth: 4, keptWhole: { width: 6, depth: 6 } },
    };

    it('still says the bin is oversized, and that it prints in one piece', () => {
      render(<SplitWarning {...keptWholeProps} />);

      expect(screen.getByText('Oversized for print bed')).toBeInTheDocument();
      expect(
        screen.getByText(
          "336×168mm doesn't fit your 256×256mm print bed. Its design turns splitting off, so it prints in one piece."
        )
      ).toBeInTheDocument();
      expect(screen.queryByText(/fits print bed/)).not.toBeInTheDocument();
    });

    it('draws the bed with the area a split would have cut to', () => {
      const { container } = render(<SplitWarning {...keptWholeProps} />);

      expect(container.querySelector('[title*="Print bed"]')?.getAttribute('title')).toBe(
        'Print bed: 256×256mm. Largest bin: 6×6 units.'
      );
    });

    it('counts no pieces in compact mode', () => {
      render(<SplitWarning {...keptWholeProps} compact />);

      expect(screen.getByText('Exceeds print size, prints in one piece')).toBeInTheDocument();
      expect(screen.queryByText(/pieces needed/)).not.toBeInTheDocument();
    });
  });

  describe('when a slant keeps the bin whole', () => {
    const slantedProps = {
      ...defaultProps,
      binWidth: 6,
      binDepth: 6,
      maxGridUnits: { width: 6, depth: 6, keptWhole: { width: 6, depth: 5.5 }, slanted: true },
      overhangMm: { width: 0, depth: 21.3649 },
    } as const;

    it('names the slant as the reason, not a switch of the design', () => {
      render(<SplitWarning {...slantedProps} />);

      expect(screen.getByText('Oversized for print bed')).toBeInTheDocument();
      expect(
        screen.getByText('This slanted bin is too big for your 256 × 256 mm print bed.')
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "A slanted bin can't be split, so lower the angle or make the bin smaller."
        )
      ).toBeInTheDocument();
      expect(screen.queryByText(/turns splitting off/)).not.toBeInTheDocument();
    });

    it('takes the size with the lean to Ask AI, to one decimal', () => {
      const ask = vi.fn();
      useAskAiEntry.setState({ ask });
      render(<SplitWarning {...slantedProps} />);

      fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
      expect(ask).toHaveBeenCalledWith({
        way: 'warning',
        text: 'My bin is 252 × 273.4 mm and my print bed is 256 × 256 mm. What are my options to print it?',
      });
    });
  });

  // The bin's own size fits; its overhang is what overruns the bed.
  it('states the size of the part, overhang included', () => {
    render(
      <SplitWarning
        {...defaultProps}
        binWidth={6}
        binDepth={4}
        overhangMm={{ width: 9, depth: 0 }}
        maxGridUnits={{ width: 5.5, depth: 6 }}
      />
    );

    expect(
      screen.getByText("261×168mm doesn't fit your 256×256mm print bed, so it prints in pieces.")
    ).toBeInTheDocument();
  });

  describe('on a grid that is not square', () => {
    const shallowProps = {
      ...defaultProps,
      gridUnitMmY: 21,
      binWidth: 8,
      binDepth: 4,
      maxGridUnits: { width: 6, depth: 12 },
    };

    it('states the depth at its own pitch, here and to Ask AI', () => {
      const ask = vi.fn();
      useAskAiEntry.setState({ ask });
      render(<SplitWarning {...shallowProps} />);

      expect(
        screen.getByText("336×84mm doesn't fit your 256×256mm print bed, so it prints in pieces.")
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }));
      expect(ask).toHaveBeenCalledWith({
        way: 'warning',
        text: 'My bin is 336 × 84 mm and my print bed is 256 × 256 mm. What are my options to print it?',
      });
    });

    it('draws the bin and the largest piece at the depth pitch', () => {
      const { container } = render(<SplitWarning {...shallowProps} />);

      // The 256 mm bed spans 56 px, so 84 mm is 18.375 px and 252 mm is 55.125 px.
      expect(container.querySelector('.bg-warning\\/30')).toHaveStyle({ height: '18.375px' });
      expect(container.querySelector('.bg-success\\/10')).toHaveStyle({ height: '55.125px' });
    });
  });

  describe('compact mode', () => {
    const oversizedProps = {
      ...defaultProps,
      binWidth: 8,
      binDepth: 4,
      compact: true,
    };

    it('shows simplified warning in compact mode', () => {
      render(<SplitWarning {...oversizedProps} />);

      expect(screen.getByText(/2 pieces needed/)).toBeInTheDocument();
    });

    it('does not show detailed explanation in compact mode', () => {
      render(<SplitWarning {...oversizedProps} />);

      expect(screen.queryByText('Oversized for print bed')).not.toBeInTheDocument();
      expect(screen.queryByText(/doesn't fit your .*print bed/)).not.toBeInTheDocument();
    });

    it('does not render print bed indicator in compact mode', () => {
      const { container } = render(<SplitWarning {...oversizedProps} />);

      const indicator = container.querySelector('[title*="Print bed"]');
      expect(indicator).not.toBeInTheDocument();
    });
  });

  describe('edge cases', () => {
    it('handles exact max size (no split needed)', () => {
      render(<SplitWarning {...defaultProps} binWidth={6} binDepth={6} />);

      expect(screen.getByText(/fits print bed/)).toBeInTheDocument();
    });

    it('handles one unit over max', () => {
      render(<SplitWarning {...defaultProps} binWidth={7} binDepth={6} compact />);

      // 7 / 6 = 2 pieces wide, 6 / 6 = 1 piece deep = 2 pieces
      expect(screen.getByText('2 pieces needed')).toBeInTheDocument();
    });

    it('handles fractional dimensions', () => {
      render(<SplitWarning {...defaultProps} binWidth={6.5} binDepth={3} />);

      // 6.5 > 6 so needs split
      expect(screen.getByText('Oversized for print bed')).toBeInTheDocument();
    });

    it('handles different grid unit sizes', () => {
      render(
        <SplitWarning
          {...defaultProps}
          gridUnitMm={50}
          gridUnitMmY={50}
          maxGridUnits={{ width: 5, depth: 5 }}
          binWidth={6}
          binDepth={3}
          compact
        />
      );

      // 6 > 5 max, so needs split
      expect(screen.getByText('2 pieces needed')).toBeInTheDocument();
    });
  });
});
