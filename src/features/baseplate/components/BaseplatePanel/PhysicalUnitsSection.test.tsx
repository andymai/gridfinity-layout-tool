import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { PhysicalUnitsSection } from './PhysicalUnitsSection';
import { useSettingsStore } from '@/core/store/settings';
import { useLayoutStore } from '@/core/store/layout';
import { mm } from '@/core/types';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { resetAllStores } from '@/test/testUtils';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';

// Undo names the reverted command in a toast through getStaticTranslation.
vi.mock('@/i18n', async () => ({
  ...(await import('@/test/mocks/i18nEcho')),
  getStaticTranslation: (key: string) => key,
}));

describe('PhysicalUnitsSection', () => {
  beforeEach(() => {
    resetAllStores();
    useBaseplatePageStore
      .getState()
      .setExportFileNameConfig({ style: 'descriptive', customName: '', format: 'stl' });
  });

  it('renders grid unit, print bed, nozzle, and max height inputs', () => {
    render(<PhysicalUnitsSection />);
    expect(screen.getByLabelText('settings.nozzleSize')).toBeInTheDocument();
    expect(screen.getByLabelText('baseplate.maxPrintHeight')).toBeInTheDocument();
    expect(screen.getByText('baseplate.gridUnit')).toBeInTheDocument();
    expect(screen.getByText('baseplate.printBedSize')).toBeInTheDocument();
  });

  it('committing a nozzle size writes through to the settings store', () => {
    render(<PhysicalUnitsSection />);
    const input = screen.getByLabelText('settings.nozzleSize');
    fireEvent.change(input, { target: { value: '0.6' } });
    fireEvent.blur(input);
    expect(useSettingsStore.getState().settings.printSettings.nozzleSizeMm).toBe(0.6);
  });

  it('hides the magnet anchor control at the standard 42mm grid', () => {
    render(<PhysicalUnitsSection />);
    expect(screen.queryByText('baseplate.magnetAnchor')).not.toBeInTheDocument();
  });

  it('offers the unlink control on a square grid', () => {
    render(<PhysicalUnitsSection />);
    expect(
      screen.getByRole('button', { name: 'gridUnitInput.unlinkAriaLabel' })
    ).toBeInTheDocument();
  });

  it('unlinking lets an independent Y pitch be committed to the layout', () => {
    render(<PhysicalUnitsSection />);
    fireEvent.click(screen.getByRole('button', { name: 'gridUnitInput.unlinkAriaLabel' }));

    const x = screen.getByLabelText('gridUnitInput.xAriaLabel');
    fireEvent.change(x, { target: { value: '40' } });
    fireEvent.blur(x);

    expect(useLayoutStore.getState().layout.gridUnitMm).toBe(40);
    expect(useLayoutStore.getState().layout.gridUnitMmY).toBe(42);
  });

  it('widens the collapsed summary to X\u00d7Y on a non-square grid', () => {
    useLayoutStore.setState({
      layout: { ...useLayoutStore.getState().layout, gridUnitMm: mm(40), gridUnitMmY: mm(42) },
    });
    render(<PhysicalUnitsSection />);
    expect(screen.getByText(/40\u00d742mm/)).toBeInTheDocument();
  });

  it('shows both pitches when the layout already has a non-square grid', () => {
    useLayoutStore.setState({
      layout: { ...useLayoutStore.getState().layout, gridUnitMmY: mm(30) },
    });
    render(<PhysicalUnitsSection />);
    expect(screen.getByLabelText('gridUnitInput.yAriaLabel')).toHaveValue(30);
  });

  it('sets the bed from a printer pick, and undo takes it back', () => {
    render(<PhysicalUnitsSection />);
    const printer = screen.getByLabelText('printBedInput.printerLabel');
    fireEvent.focus(printer);
    fireEvent.change(printer, { target: { value: 'mk4s' } });
    fireEvent.click(screen.getByRole('option', { name: 'Prusa MK4S250 × 210' }));
    expect(useLayoutStore.getState().layout.printBedSize).toBe(250);
    expect(useLayoutStore.getState().layout.printBedDepth).toBe(210);

    act(() => {
      useHistoryStore.getState().undo();
    });
    expect(useLayoutStore.getState().layout.printBedSize).toBe(256);
    expect(useLayoutStore.getState().layout.printBedDepth).not.toBe(210);
  });

  it('turns the layout low-profile base on and back off', () => {
    render(<PhysicalUnitsSection />);
    const toggle = screen.getByRole('switch', { name: 'baseplate.lowProfileBase' });
    fireEvent.click(toggle);
    expect(useLayoutStore.getState().layout.lowProfileBase).toBe(true);
    fireEvent.click(toggle);
    expect('lowProfileBase' in useLayoutStore.getState().layout).toBe(false);
  });

  it('refuses the low-profile base while snap clips would no longer fit', () => {
    const layout = useLayoutStore.getState().layout;
    useLayoutStore.setState({
      layout: {
        ...layout,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          connectorNubs: true,
          connectorStyle: 'snapClip',
        },
      },
    });
    render(<PhysicalUnitsSection />);
    expect(screen.getByRole('switch', { name: 'baseplate.lowProfileBase' })).toBeDisabled();
    expect(screen.getByText('baseplate.lowProfileBaseSnapClipBlocked')).toBeInTheDocument();
  });

  it('refuses the low-profile base for a STEP export of a stacked plate with snap clips', () => {
    const layout = useLayoutStore.getState().layout;
    useLayoutStore.setState({
      layout: {
        ...layout,
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          connectorNubs: true,
          connectorStyle: 'snapClip',
          stackPrint: { enabled: true, copies: 2, gapMm: mm(0.2) },
        },
      },
    });
    useBaseplatePageStore
      .getState()
      .setExportFileNameConfig({ style: 'descriptive', customName: '', format: 'step' });
    render(<PhysicalUnitsSection />);
    expect(screen.getByRole('switch', { name: 'baseplate.lowProfileBase' })).toBeDisabled();
  });
});
