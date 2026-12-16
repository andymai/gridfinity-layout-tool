import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MobileSettingsPanel } from './MobileSettingsPanel';

const mockUpdateSetting = vi.hoisted(() => vi.fn());

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('@/core/store/settings', () => {
  const state = {
    settings: {
      analyticsEnabled: true,
      measureUnit: 'mm',
      defaultDrawerWidth: 6,
      defaultDrawerDepth: 4,
      defaultDrawerHeight: 6,
      defaultLayerHeight: 6,
      defaultPrintBedSize: 256,
      defaultGridUnitMm: 42,
      printSettings: { nozzleSizeMm: 0.4 },
      startIn: 'last',
    },
    updateSetting: mockUpdateSetting,
  };
  const useSettingsStore = (selector: (state: Record<string, unknown>) => unknown) =>
    selector(state);
  useSettingsStore.getState = () => state;
  return { useSettingsStore };
});

vi.mock('@/core/store/labs', () => {
  const state = {
    preferences: { enabledFeatures: {} },
    isFeatureEnabled: () => false,
  };
  const useLabsStore = (selector: (state: Record<string, unknown>) => unknown) => selector(state);
  useLabsStore.getState = () => state;
  return { useLabsStore, resolveFeatureEnabled: () => false };
});

vi.mock('@/core/labs', () => ({
  getFeature: () => null,
}));

vi.mock('@/shared/hooks/useDrawerSettings', () => ({
  useDrawerSettings: () => ({
    drawer: { width: 6, depth: 4, height: 6 },
    widthStep: 1,
    depthStep: 1,
    realWorldDimensions: { width: 252, depth: 168, height: 42 },
    drawerHeightDisplayMm: 42,
    measuredMm: undefined,
    halfFitSuggestion: null,
    handleMeasuredCommit: vi.fn(),
    acceptHalfFitSuggestion: vi.fn(),
    dismissHalfFitSuggestion: vi.fn(),
    clearMeasurement: vi.fn(),
    maxGridUnits: { width: 5, depth: 5 },
    gridUnitMm: 42,
    gridUnitMmY: 42,
    heightUnitMm: 7,
    printBedSize: 256,
    printBedDepth: 256,
    halfGridMode: false,
    settings: {
      defaultDrawerWidth: 6,
      defaultDrawerDepth: 4,
      defaultDrawerHeight: 6,
      defaultLayerHeight: 6,
      defaultPrintBedSize: 256,
      defaultGridUnitMm: 42,
    },
    activeLayerHeight: 6,
    fractionalEdges: { x: 'start', y: 'start' },
    hasFractionalWidth: false,
    hasFractionalDepth: false,
    handleDrawerWidthChange: vi.fn(),
    handleDrawerDepthChange: vi.fn(),
    handleDrawerHeightChange: vi.fn(),
    handleDrawerWidthInput: vi.fn(),
    handleDrawerDepthInput: vi.fn(),
    handleHalfBinToggle: vi.fn(),
    handleSaveDefaults: vi.fn(),
    handleFractionalEdgeChange: vi.fn(),
    handleGridUnitChange: vi.fn(),
    setHeightUnitMm: vi.fn(),
    setPrintBedSize: vi.fn(),
    showSaveDefaultsConfirm: false,
    setShowSaveDefaultsConfirm: vi.fn(),
  }),
}));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  optInAnalytics: vi.fn(),
  optOutAnalytics: vi.fn(),
}));

describe('MobileSettingsPanel', () => {
  it('renders the GitHub link in legal section', () => {
    render(<MobileSettingsPanel />);
    const githubLink = screen.getByText('sidebar.github');
    expect(githubLink.closest('a')).toHaveAttribute(
      'href',
      'https://github.com/andymai/gridfinity-layout-tool'
    );
  });

  it('labels both units', () => {
    render(<MobileSettingsPanel />);
    expect(screen.getByText('sidebar.gridUnit')).toBeInTheDocument();
    expect(screen.getByText('sidebar.heightUnit')).toBeInTheDocument();
  });

  it('renders privacy and terms links', () => {
    render(<MobileSettingsPanel />);
    expect(screen.getByText('settings.privacyPolicy')).toBeInTheDocument();
    expect(screen.getByText('settings.termsOfService')).toBeInTheDocument();
  });

  it('stores the tool to start in', () => {
    render(<MobileSettingsPanel />);
    const select = screen.getByRole('combobox', { name: 'settings.general.startIn' });
    expect(select).toHaveValue('last');
    expect(Array.from(select.querySelectorAll('option'), (option) => option.textContent)).toEqual([
      'settings.general.startIn.last',
      'toolSwitcher.layout',
      'toolSwitcher.binDesigner',
      'toolSwitcher.baseplateGenerator',
    ]);
    fireEvent.change(select, { target: { value: 'designer' } });
    expect(mockUpdateSetting).toHaveBeenCalledWith('startIn', 'designer');
  });
});
