import type * as DesignSystem from '@/design-system';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PrivacyTab } from './PrivacyTab';

const mockUpdateSetting = vi.hoisted(() => vi.fn());
const mockOptIn = vi.hoisted(() => vi.fn());
const mockOptOut = vi.hoisted(() => vi.fn());
const mockClearEmailContact = vi.hoisted(() => vi.fn());
const mockPruneAnalytics = vi.hoisted(() => vi.fn());
const mockIsTrackingOptOut = vi.hoisted(() => vi.fn(() => false));
const mockState = vi.hoisted(() => ({ analyticsEnabled: true }));

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('zustand/shallow', () => ({
  useShallow: (fn: unknown) => fn,
}));

vi.mock('@/core/store', () => ({
  useSettingsStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      settings: mockState,
      updateSetting: mockUpdateSetting,
    }),
}));

vi.mock('@/design-system', async (importActual) => {
  const actual = await importActual<typeof DesignSystem>();
  return {
    ...actual,
    Checkbox: ({ checked }: { checked: boolean }) => (
      <input type="checkbox" checked={checked} readOnly />
    ),
  };
});

const trace = vi.hoisted(() => ({
  answer: null as 'allowed' | 'declined' | null,
  door: false as boolean | null,
  setAnswer: vi.fn(),
}));
vi.mock('@/shared/scanReview/serverTraceConsent', () => ({
  useServerTrace: (selector: (state: typeof trace) => unknown) => selector(trace),
  checkServerTraceDoor: () => Promise.resolve(trace.door),
}));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  optInAnalytics: mockOptIn,
  optOutAnalytics: mockOptOut,
  clearEmailContact: mockClearEmailContact,
  pruneAnalyticsData: mockPruneAnalytics,
  isTrackingOptOut: mockIsTrackingOptOut,
}));

describe('PrivacyTab', () => {
  beforeEach(() => {
    mockUpdateSetting.mockClear();
    mockOptIn.mockClear();
    mockOptOut.mockClear();
    mockClearEmailContact.mockClear();
    mockPruneAnalytics.mockClear();
    mockIsTrackingOptOut.mockReturnValue(false);
    mockState.analyticsEnabled = true;
    trace.answer = null;
    trace.door = false;
    trace.setAnswer.mockClear();
  });

  describe('server trace', () => {
    const serverSwitch = () => screen.queryByRole('switch', { name: 'settings.serverTrace' });

    it('shows no switch while the trace server is off and no yes is kept', () => {
      render(<PrivacyTab />);
      expect(serverSwitch()).not.toBeInTheDocument();
    });

    it('turns server tracing on and off while the trace server is on', () => {
      trace.door = true;
      const { rerender } = render(<PrivacyTab />);
      expect(serverSwitch()).not.toBeChecked();
      fireEvent.click(serverSwitch() as HTMLElement);
      expect(trace.setAnswer).toHaveBeenLastCalledWith('allowed');

      trace.answer = 'allowed';
      rerender(<PrivacyTab />);
      expect(serverSwitch()).toBeChecked();
      fireEvent.click(serverSwitch() as HTMLElement);
      expect(trace.setAnswer).toHaveBeenLastCalledWith('declined');
    });

    it('keeps the switch while a yes is kept, so it can always be turned off', () => {
      trace.answer = 'allowed';
      render(<PrivacyTab />);
      expect(serverSwitch()).toBeChecked();
    });
  });

  it('renders privacy heading', () => {
    render(<PrivacyTab />);
    expect(screen.getByText('settings.privacy')).toBeInTheDocument();
  });

  it('renders analytics toggle', () => {
    render(<PrivacyTab />);
    expect(screen.getByText('settings.helpImprove')).toBeInTheDocument();
  });

  it('switch reflects checked state', () => {
    render(<PrivacyTab />);
    const toggle = screen.getByRole('switch', { name: 'settings.toggleUsageData' });
    expect(toggle).toBeChecked();
  });

  it('clicking when enabled calls updateSetting(false) and optOutAnalytics', () => {
    mockState.analyticsEnabled = true;
    render(<PrivacyTab />);
    const toggle = screen.getByRole('switch', { name: 'settings.toggleUsageData' });
    fireEvent.click(toggle);
    expect(mockUpdateSetting).toHaveBeenCalledWith('analyticsEnabled', false);
    expect(mockOptOut).toHaveBeenCalled();
    expect(mockOptIn).not.toHaveBeenCalled();
  });

  it('removes the product email contact before analytics stops', () => {
    render(<PrivacyTab />);
    fireEvent.click(screen.getByRole('switch', { name: 'settings.toggleUsageData' }));
    expect(mockClearEmailContact).toHaveBeenCalled();
    expect(mockClearEmailContact.mock.invocationCallOrder[0]).toBeLessThan(
      mockOptOut.mock.invocationCallOrder[0]
    );
  });

  it('prunes analytics data when disabling analytics', () => {
    mockState.analyticsEnabled = true;
    render(<PrivacyTab />);
    const toggle = screen.getByRole('switch', { name: 'settings.toggleUsageData' });
    fireEvent.click(toggle);
    expect(mockPruneAnalytics).toHaveBeenCalledTimes(1);
  });

  it('does not prune analytics data when enabling analytics', () => {
    mockState.analyticsEnabled = false;
    render(<PrivacyTab />);
    const toggle = screen.getByRole('switch', { name: 'settings.toggleUsageData' });
    fireEvent.click(toggle);
    expect(mockPruneAnalytics).not.toHaveBeenCalled();
  });

  it('clicking when disabled calls updateSetting(true) and optInAnalytics', () => {
    mockState.analyticsEnabled = false;
    render(<PrivacyTab />);
    const toggle = screen.getByRole('switch', { name: 'settings.toggleUsageData' });
    fireEvent.click(toggle);
    expect(mockUpdateSetting).toHaveBeenCalledWith('analyticsEnabled', true);
    expect(mockOptIn).toHaveBeenCalled();
    expect(mockOptOut).not.toHaveBeenCalled();
  });

  it('shows privacy signal banner when browser signal detected and analytics disabled', () => {
    mockIsTrackingOptOut.mockReturnValue(true);
    mockState.analyticsEnabled = false;
    render(<PrivacyTab />);
    expect(screen.getByText('settings.browserPrivacySignal')).toBeInTheDocument();
  });

  it('hides privacy signal banner when user explicitly enables analytics', () => {
    mockIsTrackingOptOut.mockReturnValue(true);
    mockState.analyticsEnabled = true;
    render(<PrivacyTab />);
    expect(screen.queryByText('settings.browserPrivacySignal')).not.toBeInTheDocument();
  });

  it('does not show privacy signal banner when no signal', () => {
    mockIsTrackingOptOut.mockReturnValue(false);
    render(<PrivacyTab />);
    expect(screen.queryByText('settings.browserPrivacySignal')).not.toBeInTheDocument();
  });
});
