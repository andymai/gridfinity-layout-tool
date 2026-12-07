import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SplitOptionsSection } from './SplitOptionsSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';

describe('SplitOptionsSection', () => {
  beforeEach(() => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
    useSettingsStore.setState({
      settings: {
        ...useSettingsStore.getState().settings,
        defaultGridUnitMm: 42,
        defaultHeightUnitMm: 7,
        splitMode: 'equal',
      },
    });
    useLayoutStore.getState().setPrintBedSize(256);
  });

  it('shows only the split switch when the bin fits the print bed', () => {
    render(<SplitOptionsSection />);
    expect(screen.getByRole('switch', { name: 'Split to fit the print bed' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.queryByText('Alignment connectors')).not.toBeInTheDocument();
    expect(screen.queryByText(/Split along/)).not.toBeInTheDocument();
  });

  it('turns splitting off from the switch, and says the bin exports in one piece', async () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 } });
    render(<SplitOptionsSection />);

    await userEvent.click(screen.getByRole('switch', { name: 'Split to fit the print bed' }));

    expect(useDesignerStore.getState().params.splitToFitBed).toBe(false);
    expect(
      screen.getByText('Larger than your 256 × 256 mm print bed. It exports in one piece.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Alignment connectors')).not.toBeInTheDocument();
  });

  it('turns on cutting along grid lines, and turns it back off', async () => {
    const user = userEvent.setup();
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 7, depth: 3 } });
    render(<SplitOptionsSection />);
    const toggle = screen.getByRole('switch', { name: 'Cut along grid lines' });

    await user.click(toggle);
    expect(useDesignerStore.getState().params.splitMode).toBe('gridLines');

    await user.click(toggle);
    expect(useDesignerStore.getState().params.splitMode).toBeUndefined();
  });

  it('says when grid lines give way to equal pieces on a hollow bin', () => {
    // A 189mm bed fits 4.5 units: grid lines would cut 9x9 into 3x3, equal into 2x2.
    useLayoutStore.getState().setPrintBedSize(189);
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 9, depth: 9, splitMode: 'gridLines' },
    });
    render(<SplitOptionsSection />);
    expect(screen.getByText(/so this bin is cut into equal pieces/)).toBeInTheDocument();
  });

  it('renders when bin exceeds print bed', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 },
    });

    render(<SplitOptionsSection />);
    expect(screen.getByText('Alignment connectors')).toBeInTheDocument();
  });

  it('shows split axis info', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3, height: 3 },
    });

    render(<SplitOptionsSection />);
    expect(screen.getByText(/width.*2 pieces/)).toBeInTheDocument();
  });

  it('toggles alignment connectors', async () => {
    const user = userEvent.setup();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 },
    });

    render(<SplitOptionsSection />);
    await user.click(screen.getByRole('switch', { name: 'Alignment connectors' }));

    expect(useDesignerStore.getState().params.splitConnectors?.enabled).toBe(false);
  });

  it('shows only the toggle, no parameter controls', () => {
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 },
    });

    render(<SplitOptionsSection />);
    expect(screen.getByText('Alignment connectors')).toBeInTheDocument();
    // No individual parameter inputs exposed
    expect(screen.queryByText('Fit clearance')).not.toBeInTheDocument();
    expect(screen.queryByText('Tongue width')).not.toBeInTheDocument();
    expect(screen.queryByText('Tongue depth')).not.toBeInTheDocument();
  });

  it('shows the wall connectors toggle even when alignment connectors are enabled', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 8,
        depth: 3,
        splitConnectors: { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: true },
      },
    });

    render(<SplitOptionsSection />);
    expect(screen.getByText('Wall connectors')).toBeInTheDocument();
  });

  it('shows the wall connectors toggle independently when alignment connectors are off', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 8,
        depth: 3,
        // Alignment connectors OFF — wall connectors are a sibling toggle, still offered.
        splitConnectors: { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: false },
      },
    });

    render(<SplitOptionsSection />);
    expect(screen.getByText('Wall connectors')).toBeInTheDocument();
  });

  it('toggles wall connectors with alignment connectors disabled', async () => {
    const user = userEvent.setup();
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 8,
        depth: 3,
        splitConnectors: { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: false },
      },
    });

    render(<SplitOptionsSection />);
    await user.click(screen.getByRole('switch', { name: 'Wall connectors' }));

    expect(useDesignerStore.getState().params.splitConnectors?.wallConnector).toBe('key');
  });

  describe('split mode', () => {
    const OVERSIZED = { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 };

    it('follows the app setting by default, and names it', () => {
      useDesignerStore.setState({ params: OVERSIZED });
      useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
      render(<SplitOptionsSection />);

      expect(screen.getByRole('radio', { name: 'Default' })).toHaveAttribute(
        'aria-checked',
        'true'
      );
      expect(screen.getByText('Follows the app setting: Along grid lines.')).toBeInTheDocument();
      expect(screen.getByText(/Each piece keeps whole feet/)).toBeInTheDocument();
    });

    it('stores a choice on the design, and drops it again on Default', async () => {
      useDesignerStore.setState({ params: OVERSIZED });
      render(<SplitOptionsSection />);

      await userEvent.click(screen.getByRole('radio', { name: 'Along grid lines' }));
      expect(useDesignerStore.getState().params.splitMode).toBe('gridLines');
      expect(screen.getByText(/Each piece keeps whole feet/)).toBeInTheDocument();

      await userEvent.click(screen.getByRole('radio', { name: 'Default' }));
      expect(useDesignerStore.getState().params.splitMode).toBeUndefined();
      expect(screen.queryByText(/Each piece keeps whole feet/)).not.toBeInTheDocument();
    });

    it('keeps equal pieces for a design that chose them, whatever the app says', () => {
      useDesignerStore.setState({ params: { ...OVERSIZED, splitMode: 'equal' } });
      useSettingsStore.getState().updateSetting('splitMode', 'gridLines');
      render(<SplitOptionsSection />);

      expect(screen.getByRole('radio', { name: 'Equal pieces' })).toHaveAttribute(
        'aria-checked',
        'true'
      );
      expect(screen.queryByText(/Each piece keeps whole feet/)).not.toBeInTheDocument();
    });
  });
});
