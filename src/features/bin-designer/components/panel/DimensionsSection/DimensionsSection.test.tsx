import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DimensionsSection } from './DimensionsSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { useSettingsStore } from '@/core/store';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';

vi.mock('@/features/bin-designer/settingsManifest', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  jumpToDesignerControl: vi.fn(),
}));

describe('DimensionsSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
  });

  describe('a bin past the print bed', () => {
    const big = (): void => {
      useDesignerStore.setState({
        params: { ...DEFAULT_BIN_PARAMS, width: 7, depth: 7 },
        ui: { ...DEFAULT_UI_STATE },
      });
    };

    it('says nothing about the bed when the bin fits', () => {
      render(<DimensionsSection />);
      expect(screen.queryByRole('button', { name: 'Print fit' })).not.toBeInTheDocument();
    });

    it('says that it prints in pieces, and jumps to Print fit', () => {
      big();
      render(<DimensionsSection />);
      expect(screen.getByText(/print bed\. It prints in pieces\./)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Print fit' }));
      expect(jumpToDesignerControl).toHaveBeenCalledWith('bd-print-fit');
    });

    it('says that it exports whole when the split is off', () => {
      big();
      useDesignerStore.setState((state) => ({ params: { ...state.params, splitToFitBed: false } }));
      render(<DimensionsSection />);
      expect(screen.getByText(/It exports in one piece\./)).toBeInTheDocument();
    });
  });

  it('renders dimension controls', () => {
    render(<DimensionsSection />);
    expect(screen.getByLabelText('Width')).toBeInTheDocument();
    expect(screen.getByLabelText('Depth')).toBeInTheDocument();
    expect(screen.getByLabelText('Height')).toBeInTheDocument();
  });

  // jsdom has no layout, so this pins the classes the narrow-panel fit relies on.
  // `panel-layout.spec.ts` measures the real thing in Chromium.
  it('wraps Depth to its own row before a stepper shrinks below its buttons', () => {
    render(<DimensionsSection />);
    const widthColumn = screen.getByLabelText('Width').closest('.flex-col');
    const depthColumn = screen.getByLabelText('Depth').closest('.flex-col');
    expect(widthColumn?.parentElement).toBe(depthColumn?.parentElement);
    expect(widthColumn?.parentElement).toHaveClass('flex-wrap');
    for (const column of [widthColumn, depthColumn]) {
      expect(column).toHaveClass('min-w-min', 'flex-1');
      expect(column).not.toHaveClass('min-w-0');
    }
  });

  it('stops the depth input at 20 when the width is 50, and says why', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 50, depth: 20 } });
    render(<DimensionsSection />);
    expect(screen.getByLabelText('Depth')).toHaveAttribute('max', '20');
    expect(screen.getByLabelText('Width')).toHaveAttribute('max', '50');
    expect(
      screen.getByText('Width × depth stops at 1024 square units, such as 32 × 32 or 50 × 20.')
    ).toBeInTheDocument();
  });

  it('stops each input at 16 while a wall pattern is on, and says why', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true },
      },
    });
    render(<DimensionsSection />);
    expect(screen.getByLabelText('Width')).toHaveAttribute('max', '16');
    expect(screen.getByLabelText('Depth')).toHaveAttribute('max', '16');
    expect(
      screen.getByText('Width and depth stop at 16 while a pattern or custom shape is on.')
    ).toBeInTheDocument();
  });

  it('renders the exterior-wall collar control with its mm readout', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, extraWallHeightMm: 8 },
    });
    render(<DimensionsSection />);
    expect(screen.getByLabelText('Extra wall height')).toBeInTheDocument();
    expect(screen.getByText('8 mm')).toBeInTheDocument();
  });

  it('says what a height unit is in millimetres', () => {
    render(<DimensionsSection />);
    expect(
      screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '3u · 21 mm')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /About Height/ }));
    expect(screen.getByText(/1u is 7 mm/)).toBeVisible();
  });

  it('tells a touch screen that wall patterns skip the extra wall height', () => {
    render(<DimensionsSection />);
    fireEvent.click(screen.getByRole('button', { name: /About Extra wall height/ }));
    expect(screen.getByText(/raise Height instead/)).toBeVisible();
  });

  it('shows the inside size under the outside size', () => {
    render(<DimensionsSection />);
    expect(screen.getByText('84 × 84 × 21 mm')).toBeInTheDocument();
    expect(screen.getByText('Inside')).toBeInTheDocument();
    expect(screen.getByText('81.1 × 81.1 × 14 mm')).toBeInTheDocument();
  });

  it('explains what the inside size leaves out behind a dot a touch screen can open', () => {
    render(<DimensionsSection />);
    expect(screen.queryByText(/before dividers, scoops and label tabs/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /About Inside/ }));
    expect(screen.getByText(/before dividers, scoops and label tabs/)).toBeVisible();
  });

  it('gives a flat base more inside height than a socketed one', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
      },
    });
    render(<DimensionsSection />);
    expect(screen.getByText('81.1 × 81.1 × 19.8 mm')).toBeInTheDocument();
  });

  it('hides the inside size for a solid block, which has no cavity', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      },
    });
    render(<DimensionsSection />);
    expect(screen.queryByText('Inside')).not.toBeInTheDocument();
  });

  it('hides the half-unit edge controls for whole-unit bins', () => {
    render(<DimensionsSection />);
    expect(screen.queryByText('Half-unit edge position')).not.toBeInTheDocument();
  });

  it('shows the half-unit edge control only for the fractional axis', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 2.5, depth: 2 },
    });
    render(<DimensionsSection />);
    expect(screen.getByText('Half-unit edge position')).toBeInTheDocument();
    expect(screen.getByText('Left')).toBeInTheDocument();
    expect(screen.getByText('Right')).toBeInTheDocument();
    // Depth is whole — no front/back (bottom/top) toggle.
    expect(screen.queryByText('Bottom')).not.toBeInTheDocument();
  });

  it('hides the edge control in half-sockets mode', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 2.5,
        depth: 2,
        base: { ...DEFAULT_BIN_PARAMS.base, halfSockets: true },
      },
    });
    render(<DimensionsSection />);
    expect(screen.queryByText('Half-unit edge position')).not.toBeInTheDocument();
  });

  it('reads the sizes in the unit the user measures in, with the millimetres on hover', () => {
    useSettingsStore.getState().updateSetting('measureUnit', 'cm');
    try {
      render(<DimensionsSection />);
      const outer = screen.getByText('8.4 × 8.4 × 2.1 cm');
      expect(outer).toHaveAttribute('title', '84 × 84 × 21 mm');
      expect(screen.getByText('2.1 cm')).toHaveAttribute('title', '21 mm');
    } finally {
      useSettingsStore.getState().updateSetting('measureUnit', 'mm');
    }
  });
});
