import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PrintFitSection } from './PrintFitSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store';
import { DEFAULT_BIN_PARAMS, DEFAULT_UI_STATE } from '@/features/bin-designer/constants';
import { resetAllStores } from '@/test/testUtils';
import { layoutCommands } from '@/test/layoutCommands';

describe('PrintFitSection', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS },
      ui: { ...DEFAULT_UI_STATE },
    });
    layoutCommands.setPrintBedSize(256);
  });

  afterEach(() => {
    useSettingsStore.getState().updateSettings({
      printSettings: { ...useSettingsStore.getState().settings.printSettings, nozzleSizeMm: 0.4 },
    });
  });

  it("says the bin fits the active layout's bed", () => {
    render(<PrintFitSection />);
    expect(screen.getByText('Fits a 256 × 256 mm bed')).toBeInTheDocument();
    expect(screen.queryByText('Split to fit the print bed')).not.toBeInTheDocument();
  });

  it("reads the layout's bed, not the default for new layouts", () => {
    useSettingsStore.getState().updateSettings({ defaultPrintBedSize: 256 });
    layoutCommands.setPrintBedSize(220, 180);
    render(<PrintFitSection />);
    expect(screen.getByText('Fits a 220 × 180 mm bed')).toBeInTheDocument();
  });

  it("changes the layout's bed from its bed control", () => {
    useSettingsStore.getState().updateSettings({ defaultPrintBedSize: 256 });
    render(<PrintFitSection />);
    const width = screen.getByLabelText('Print bed width');
    fireEvent.change(width, { target: { value: '180' } });
    fireEvent.blur(width);
    expect(useLayoutStore.getState().layout.printBedSize).toBe(180);
    expect(useSettingsStore.getState().settings.defaultPrintBedSize).toBe(256);
    expect(screen.getByText('Fits a 180 × 180 mm bed')).toBeInTheDocument();

    act(() => useHistoryStore.getState().undo());
    expect(screen.getByText('Fits a 256 × 256 mm bed')).toBeInTheDocument();
  });

  it('shows the nozzle size from the print settings', () => {
    useSettingsStore.getState().updateSettings({
      printSettings: { ...useSettingsStore.getState().settings.printSettings, nozzleSizeMm: 0.6 },
    });
    render(<PrintFitSection />);
    expect(screen.getByText('0.6 mm')).toBeInTheDocument();
  });

  it('opens print settings from print fit', () => {
    const tabs: unknown[] = [];
    const handler = (e: Event) => tabs.push((e as CustomEvent<{ tab?: string }>).detail.tab);
    window.addEventListener('open-settings-modal', handler);
    render(<PrintFitSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    window.removeEventListener('open-settings-modal', handler);
    expect(tabs).toEqual(['print']);
  });

  it('shows the split notice and options once the bin overruns the bed', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 3 } });
    render(<PrintFitSection />);
    expect(screen.queryByText(/^Fits a/)).not.toBeInTheDocument();
    expect(screen.getByText('Split to fit the print bed')).toBeInTheDocument();
    expect(screen.getByLabelText('Print bed width')).toBeInTheDocument();
  });

  it('says a long bin fits diagonally', () => {
    useDesignerStore.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 1.5, depth: 7 } });
    render(<PrintFitSection />);
    expect(
      screen.getByText('Fits your 256 × 256 mm print bed laid diagonally. Turn it in your slicer.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Fits a/)).not.toBeInTheDocument();
  });

  it('warns about a slanted bin too long for the bed', () => {
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        width: 6,
        depth: 6,
        height: 6,
        slant: { angleDeg: 45, side: 'right' },
      },
    });
    render(<PrintFitSection />);
    expect(
      screen.getByText('This slanted bin is too big for your 256 × 256 mm print bed.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Split to fit the print bed')).not.toBeInTheDocument();
  });
});
