import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { SlotConfigurator } from './SlotConfigurator';

describe('SlotConfigurator', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: false, pitch: 20 },
        },
      },
    });
  });

  it('renders without crashing', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/direction/i)).toBeInTheDocument();
  });

  it('explains why an auto piece stops short of the rim on a lipped bin', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/stacked bin's feet/)).toBeInTheDocument();
  });

  it('drops the explanation for a set height and without a stacking lip', () => {
    const { params } = useDesignerStore.getState();
    useDesignerStore.setState({
      params: { ...params, dividerPieces: { ...params.dividerPieces, height: 10 } },
    });
    const partial = render(<SlotConfigurator />);
    expect(screen.queryByText(/stacked bin's feet/)).not.toBeInTheDocument();
    partial.unmount();

    useDesignerStore.setState({
      params: {
        ...params,
        base: { ...params.base, stackingLip: false },
      },
    });
    render(<SlotConfigurator />);
    expect(screen.queryByText(/stacked bin's feet/)).not.toBeInTheDocument();
  });

  it('shows direction toggle buttons', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/vertical/i)).toBeInTheDocument();
    expect(screen.getByText(/horizontal/i)).toBeInTheDocument();
  });

  it('shows active direction', () => {
    render(<SlotConfigurator />);
    const horizontalButton = screen.getByText(/horizontal/i);
    expect(horizontalButton).toHaveClass('bg-accent');
  });

  it('switches to vertical direction when clicked', () => {
    const setParam = vi.fn();
    useDesignerStore.setState({ setParam });

    render(<SlotConfigurator />);
    const verticalButton = screen.getByText(/vertical/i);
    fireEvent.click(verticalButton);

    expect(setParam).toHaveBeenCalled();
  });

  it('shows slot count', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/^\d+ dividers$/i)).toBeInTheDocument();
  });

  it('turns the floor groove off through the divider piece config', () => {
    const setParam = vi.fn();
    useDesignerStore.setState({ setParam });

    render(<SlotConfigurator />);
    fireEvent.click(screen.getByRole('switch', { name: /^floor groove$/i }));

    expect(setParam).toHaveBeenCalledWith(
      'dividerPieces',
      expect.objectContaining({ floorGroove: false })
    );
  });

  it('shows slot spacing control', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/compartment width/i)).toBeInTheDocument();
  });

  it('shows divider height control', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/divider height/i)).toBeInTheDocument();
  });

  it('shows divider thickness control', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/divider thickness/i)).toBeInTheDocument();
  });

  it('shows divider clearance control', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/fit tolerance/i)).toBeInTheDocument();
  });

  it('offers a piece fit beside the fit tolerance', () => {
    render(<SlotConfigurator />);
    expect(screen.getByRole('spinbutton', { name: /^piece fit$/i })).toBeInTheDocument();
  });

  it('writes the piece fit to the divider piece config, clamped to its range', () => {
    const setParam = vi.fn();
    useDesignerStore.setState({ setParam });

    render(<SlotConfigurator />);
    const control = screen.getByRole('spinbutton', { name: /^piece fit$/i });
    fireEvent.change(control, { target: { value: '0.5' } });
    fireEvent.blur(control);

    expect(setParam).toHaveBeenCalledWith(
      'dividerPieces',
      expect.objectContaining({
        pieceFit: 0.3,
        clearance: DEFAULT_BIN_PARAMS.dividerPieces.clearance,
      })
    );
  });

  it('caps the piece fit where a thin piece would lose its printable seat', () => {
    const { params } = useDesignerStore.getState();
    useDesignerStore.setState({
      params: {
        ...params,
        dividerPieces: { ...params.dividerPieces, thickness: 0.8, pieceFit: 0.3 },
      },
    });
    render(<SlotConfigurator />);
    expect(screen.getByRole('spinbutton', { name: /^piece fit$/i })).toHaveValue(0.1);
  });

  it('shows a piece fit off the 0.1mm grid as entered', () => {
    const { params } = useDesignerStore.getState();
    useDesignerStore.setState({
      params: { ...params, dividerPieces: { ...params.dividerPieces, pieceFit: 0.15 } },
    });
    render(<SlotConfigurator />);
    expect(screen.getByRole('spinbutton', { name: /^piece fit$/i })).toHaveValue(0.15);
  });

  it('offers the divider fit test', () => {
    render(<SlotConfigurator />);
    expect(screen.getByRole('button', { name: /^print fit test$/i })).toBeInTheDocument();
  });

  it('shows the default fit tolerance as 0.25, not rounded to 0.3', () => {
    render(<SlotConfigurator />);
    expect(screen.getByRole('spinbutton', { name: /^fit tolerance$/i })).toHaveValue(0.25);
  });

  it('shows calculated divider dimensions', () => {
    render(<SlotConfigurator />);
    // The component shows dimensions at the bottom
    const texts = screen.getAllByText(/mm/i);
    expect(texts.length).toBeGreaterThan(0);
  });

  it('divider length tracks params.gridUnitMm (regression: panel must match mesh)', () => {
    // Identical configs at 42mm vs 30mm gridUnitMm produce different
    // divider lengths because innerD scales with the user-set grid unit.
    // Pre-fix, both render the 42mm-based length regardless.
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 2,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: false, pitch: 20 },
        },
      },
    });
    const standard = render(<SlotConfigurator />);
    const standardText = standard.container.textContent ?? '';
    standard.unmount();

    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 2,
        gridUnitMm: 30,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: false, pitch: 20 },
        },
      },
    });
    const halfPitch = render(<SlotConfigurator />);
    const halfPitchText = halfPitch.container.textContent ?? '';

    // 42mm bin has innerD ≈ 81.1, 30mm bin ≈ 57.1 → different length renders
    expect(standardText).not.toBe(halfPitchText);
    expect(standardText).toContain('82 ×');
    expect(halfPitchText).toContain('58 ×');
  });

  it('shows a piece length that holds in both slots of a 1.6 mm wall', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 3,
        depth: 3,
        height: 6,
        wallThickness: 1.6,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 40 },
          y: { enabled: false, pitch: 40 },
        },
      },
    });
    const { container } = render(<SlotConfigurator />);
    expect(container.textContent).toContain('123.5');
  });

  it('shows auto height when divider height is auto', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        dividerPieces: {
          height: 'auto',
          thickness: 1.2,
          clearance: 0.2,
          floorGroove: true,
        },
      },
    });
    render(<SlotConfigurator />);
    expect(screen.getByText(/^Auto \(/)).toBeInTheDocument();
  });

  it('updates divider thickness when changed', () => {
    const setParam = vi.fn();
    useDesignerStore.setState({ setParam });

    render(<SlotConfigurator />);
    const spinbuttons = screen.getAllByRole('spinbutton');
    const thicknessControl = spinbuttons.find((el) =>
      el.getAttribute('aria-label')?.includes('thickness')
    );

    if (thicknessControl) {
      fireEvent.change(thicknessControl, { target: { value: '1.5' } });
      fireEvent.blur(thicknessControl);
      expect(setParam).toHaveBeenCalled();
    }
  });

  it('updates slot pitch when changed', () => {
    const setParam = vi.fn();
    useDesignerStore.setState({ setParam });

    render(<SlotConfigurator />);
    const spinbuttons = screen.getAllByRole('spinbutton');
    const pitchControl = spinbuttons.find((el) => el.getAttribute('aria-label')?.includes('width'));

    if (pitchControl) {
      fireEvent.change(pitchControl, { target: { value: '25' } });
      fireEvent.blur(pitchControl);
      expect(setParam).toHaveBeenCalled();
    }
  });

  it('shows a both-directions toggle button', () => {
    render(<SlotConfigurator />);
    expect(screen.getByText(/both/i)).toBeInTheDocument();
  });

  it('enables both axes when both is clicked', () => {
    const setParam = vi.fn();
    useDesignerStore.setState({ setParam });

    render(<SlotConfigurator />);
    fireEvent.click(screen.getByText(/both/i));

    expect(setParam).toHaveBeenCalledWith(
      'slotConfig',
      expect.objectContaining({
        x: expect.objectContaining({ enabled: true }),
        y: expect.objectContaining({ enabled: true }),
      })
    );
  });

  it('shows a spacing control per direction when both axes are enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: true, pitch: 30 },
        },
      },
    });
    render(<SlotConfigurator />);

    const bothButton = screen.getByText(/both/i);
    expect(bothButton).toHaveClass('bg-accent');

    const spinbuttons = screen.getAllByRole('spinbutton');
    const pitchControls = spinbuttons.filter((el) =>
      el.getAttribute('aria-label')?.includes('Compartment width')
    );
    expect(pitchControls).toHaveLength(2);
  });

  it('shows the cross divider style toggle only when both axes are enabled', () => {
    const single = render(<SlotConfigurator />);
    expect(screen.queryByText(/interlocking/i)).not.toBeInTheDocument();
    single.unmount();

    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: true, pitch: 20 },
        },
      },
    });
    render(<SlotConfigurator />);
    expect(screen.getByText(/interlocking/i)).toBeInTheDocument();
    expect(screen.getByText(/per compartment/i)).toBeInTheDocument();
  });

  it('sets crossStyle when per-compartment is clicked', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: true, pitch: 20 },
        },
      },
    });
    const setParam = vi.fn();
    useDesignerStore.setState({ setParam });

    render(<SlotConfigurator />);
    fireEvent.click(screen.getByText(/per compartment/i));

    expect(setParam).toHaveBeenCalledWith(
      'slotConfig',
      expect.objectContaining({ crossStyle: 'insert' })
    );
  });

  it('shows the long-direction picker and short piece dimensions in insert mode', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 2,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: true, pitch: 20 },
          crossStyle: 'insert',
          longAxis: 'y',
        },
      },
    });
    const { container } = render(<SlotConfigurator />);
    expect(screen.getByText(/full-length direction/i)).toBeInTheDocument();
    const text = container.textContent ?? '';
    expect(text).toMatch(/middle/i);
    expect(text).toMatch(/edge/i);
  });

  it('warns when the divider is too thin for per-compartment mode', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: true, pitch: 20 },
          crossStyle: 'insert',
        },
        dividerPieces: { height: 'auto', thickness: 1.0, clearance: 0.25, floorGroove: true },
      },
    });
    render(<SlotConfigurator />);
    expect(screen.getByText(/at least 1\.2mm/i)).toBeInTheDocument();
  });

  it('shows divider dimensions for both pieces when both axes are enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        depth: 3,
        slotConfig: {
          ...DEFAULT_BIN_PARAMS.slotConfig,
          x: { enabled: true, pitch: 20 },
          y: { enabled: true, pitch: 20 },
        },
      },
    });
    const { container } = render(<SlotConfigurator />);
    const text = container.textContent ?? '';
    expect(text).toMatch(/vertical.*×.*mm.*horizontal.*×.*mm/is);
  });

  describe('partial-length pieces', () => {
    const bothLap = (partialStyle?: 'full' | 'snappable' | 'lengthSet') => ({
      ...DEFAULT_BIN_PARAMS,
      width: 4,
      depth: 3,
      slotConfig: {
        ...DEFAULT_BIN_PARAMS.slotConfig,
        x: { enabled: true, pitch: 20 },
        y: { enabled: true, pitch: 20 },
        crossStyle: 'lap' as const,
        partialStyle,
      },
    });

    it('offers the piece-lengths selector in lap mode', () => {
      useDesignerStore.setState({ params: bothLap() });
      render(<SlotConfigurator />);
      expect(screen.getByText(/piece lengths/i)).toBeInTheDocument();
      expect(screen.getByText(/length set/i)).toBeInTheDocument();
    });

    it('sets partialStyle when a length option is clicked', () => {
      const setParam = vi.fn();
      useDesignerStore.setState({ params: bothLap(), setParam });
      render(<SlotConfigurator />);
      fireEvent.click(screen.getByText(/length set/i));
      expect(setParam).toHaveBeenCalledWith(
        'slotConfig',
        expect.objectContaining({ partialStyle: 'lengthSet' })
      );
    });

    it('disables the selector and notes the requirement in insert mode', () => {
      useDesignerStore.setState({
        params: {
          ...bothLap('lengthSet'),
          slotConfig: {
            ...bothLap('lengthSet').slotConfig,
            crossStyle: 'insert' as const,
            longAxis: 'y' as const,
          },
          dividerPieces: { height: 'auto', thickness: 1.6, clearance: 0.25, floorGroove: true },
        },
      });
      render(<SlotConfigurator />);
      expect(screen.getByText(/interlocking cross dividers/i)).toBeInTheDocument();
      const lengthSetButton = screen.getByText(/length set/i);
      expect(lengthSetButton).toBeDisabled();
    });

    it('summarizes the length-set family in the readout', () => {
      useDesignerStore.setState({ params: bothLap('lengthSet') });
      const { container } = render(<SlotConfigurator />);
      // Count, length range, and height (× {height}mm) all stay visible.
      expect(container.textContent ?? '').toMatch(/\d+ pieces,.*×.*mm/i);
    });

    it('warns when the divider is too thin for snappable pieces', () => {
      useDesignerStore.setState({
        params: {
          ...bothLap('snappable'),
          dividerPieces: { height: 'auto', thickness: 0.8, clearance: 0.25, floorGroove: true },
        },
      });
      render(<SlotConfigurator />);
      expect(screen.getByText(/for snappable pieces/i)).toBeInTheDocument();
    });
  });
});
