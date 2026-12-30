import { beforeEach, describe, it, expect, vi, onTestFinished } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useMobileStore } from '@/core/store/mobile';
import { useSessionStore } from '@/core/sync/session/useSession';
import { resetAllStores } from '@/test/testUtils';
import { MobileSettingsPanel } from './MobileSettingsPanel';

const mockUpdateSetting = vi.hoisted(() => vi.fn());
const mockDrawer = vi.hoisted((): { overrides: Record<string, unknown> } => ({ overrides: {} }));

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
  useSettingsStore.setState = vi.fn();
  return { useSettingsStore, DEFAULT_SETTINGS: state.settings };
});

vi.mock('@/core/store/labs', () => {
  const state = {
    preferences: { enabledFeatures: {} },
    isFeatureEnabled: () => false,
  };
  const useLabsStore = (selector: (state: Record<string, unknown>) => unknown) => selector(state);
  useLabsStore.getState = () => state;
  useLabsStore.setState = vi.fn();
  return { useLabsStore, resolveFeatureEnabled: () => false };
});

vi.mock('@/core/labs', async (importOriginal) => ({
  ...(await importOriginal<object>()),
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
    handleFractionalEdgeChange: vi.fn(),
    handleGridUnitChange: vi.fn(),
    setHeightUnitMm: vi.fn(),
    setPrintBedSize: vi.fn(),
    ...mockDrawer.overrides,
  }),
}));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  optInAnalytics: vi.fn(),
  optOutAnalytics: vi.fn(),
}));

/** The `detail` of each request for the settings dialog, in order. */
function recordSettingsRequests(): unknown[] {
  const details: unknown[] = [];
  const record = (e: Event) => details.push((e as CustomEvent<unknown>).detail);
  window.addEventListener('open-settings-modal', record);
  onTestFinished(() => window.removeEventListener('open-settings-modal', record));
  return details;
}

const appSettingsButton = () =>
  screen.getByRole('button', { name: /mobile\.settings\.openAppSettings/ });

describe('MobileSettingsPanel', () => {
  beforeEach(() => {
    resetAllStores();
  });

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

  it('ties the drawer size labels to their fields', () => {
    render(<MobileSettingsPanel />);
    const control = (text: string) =>
      screen.getByText<HTMLLabelElement>(text, { selector: 'label' }).control;
    const field = (name: string) => screen.getByRole('spinbutton', { name });
    expect(control('common.widthUnits')).toBe(field('sidebar.drawerWidthAria'));
    expect(control('common.depthUnits')).toBe(field('sidebar.drawerDepthAria'));
  });

  it('asks for the side of a half column', () => {
    const handleFractionalEdgeChange = vi.fn();
    mockDrawer.overrides = {
      drawer: { width: 6.5, depth: 4, height: 6 },
      hasFractionalWidth: true,
      handleFractionalEdgeChange,
    };
    onTestFinished(() => {
      mockDrawer.overrides = {};
    });
    render(<MobileSettingsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'sidebar.right' }));
    expect(handleFractionalEdgeChange).toHaveBeenCalledWith('x', 'end');
    expect(screen.queryByRole('button', { name: 'sidebar.top' })).not.toBeInTheDocument();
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

  it('asks for the settings dialog without a tab from the app settings button', () => {
    const requests = recordSettingsRequests();
    render(<MobileSettingsPanel />);
    fireEvent.click(appSettingsButton());
    expect(requests).toEqual([null]);
  });

  it('asks for the account tab of the settings dialog from the account dock', () => {
    const session = useSessionStore.getState();
    onTestFinished(() => useSessionStore.setState(session, true));
    useSessionStore.setState({ status: 'anonymous', user: null });
    const requests = recordSettingsRequests();
    render(<MobileSettingsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'dock.openMenu' }));
    fireEvent.click(screen.getByRole('button', { name: 'dock.settings' }));
    expect(requests).toEqual([{ tab: 'account' }]);
  });

  it('closes the panel, then opens the help window from the help row', () => {
    useMobileStore.getState().setActiveMobilePanel('settings');
    const panelsAtRequest: unknown[] = [];
    const record = () => panelsAtRequest.push(useMobileStore.getState().activeMobilePanel);
    window.addEventListener('open-help-modal', record);
    onTestFinished(() => window.removeEventListener('open-help-modal', record));
    render(<MobileSettingsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'mobile.help' }));
    expect(panelsAtRequest).toEqual([null]);
  });

  it('mounts no settings dialog, or loading state for one, of its own', () => {
    render(<MobileSettingsPanel />);
    fireEvent.click(appSettingsButton());
    expect([...screen.queryAllByRole('status'), ...screen.queryAllByRole('dialog')]).toEqual([]);
  });
});
