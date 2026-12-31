import type * as DesignSystem from '@/design-system';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { useServerTrace } from '@/shared/scanReview/serverTraceConsent';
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

const flags = vi.hoisted(() => ({ aiTrace: false, saved: true }));
vi.mock('@/shared/hooks/useFeatureFlag', () => ({ useFeatureFlag: () => flags.aiTrace }));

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

const trace = vi.hoisted(() => ({ door: false, namedAi: undefined as boolean | undefined }));
vi.mock('@/shared/scanReview/serverTraceConsent', async () => {
  const { create } = await import('zustand');
  type Answer = 'allowed' | 'declined' | null;
  const useServerTrace = create<{
    answer: Answer;
    door: boolean | null;
    setAnswer: (answer: Answer, model?: boolean) => void;
  }>((set) => ({
    answer: null,
    door: null,
    setAnswer: (answer, model) => {
      trace.namedAi = model;
      set({ answer });
    },
  }));
  return {
    useServerTrace,
    // What the scan windows follow: the switch as the browser saved it.
    aiTraceOn: () => flags.aiTrace && flags.saved,
    // As in production, the door's answer reaches the store after a round trip.
    checkServerTraceDoor: async () => {
      await Promise.resolve();
      useServerTrace.setState({ door: trace.door });
      return trace.door;
    },
  };
});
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
    trace.door = false;
    useServerTrace.setState({ answer: null, door: null });
    useAskAiStore.setState({ available: false });
  });

  describe('server trace', () => {
    const choices = () => screen.queryByRole('radiogroup', { name: 'settings.serverTrace' });
    const choice = (name: string) => screen.getByRole('radio', { name });

    it('shows no choice while the trace server is off and no answer is kept', async () => {
      render(<PrivacyTab />);
      await act(async () => {});
      expect(useServerTrace.getState().door).toBe(false);
      expect(choices()).not.toBeInTheDocument();
    });

    it('names the AI trace and where its photo goes, while that trace is on', async () => {
      flags.aiTrace = true;
      trace.door = true;
      try {
        render(<PrivacyTab />);
        await screen.findByRole('radiogroup', { name: 'settings.aiTrace' });
        expect(screen.getByText('settings.aiTraceData')).toBeInTheDocument();
        expect(screen.queryByText('settings.serverTraceData')).not.toBeInTheDocument();
        expect(choice('settings.aiTraceAsk')).toBeChecked();
        fireEvent.click(choice('settings.aiTraceAlways'));
        expect(useServerTrace.getState().answer).toBe('allowed');
        // With the trace that the text named, so the answer cannot land on the other one.
        expect(trace.namedAi).toBe(true);
      } finally {
        flags.aiTrace = false;
      }
    });

    it('names the GPU trace while the browser could not save the Labs switch, as the scans use it', async () => {
      flags.aiTrace = true;
      flags.saved = false;
      trace.door = true;
      try {
        render(<PrivacyTab />);
        await screen.findByRole('radiogroup', { name: 'settings.serverTrace' });
        expect(screen.queryByText('settings.aiTraceData')).not.toBeInTheDocument();
        fireEvent.click(choice('settings.serverTraceAlways'));
        expect(trace.namedAi).toBe(false);
      } finally {
        flags.aiTrace = false;
        flags.saved = true;
      }
    });

    it('asks each scan until the reader picks, and keeps the answer picked', async () => {
      trace.door = true;
      render(<PrivacyTab />);
      await screen.findByRole('radiogroup', { name: 'settings.serverTrace' });
      expect(choice('settings.serverTraceAsk')).toBeChecked();

      fireEvent.click(choice('settings.serverTraceAlways'));
      expect(useServerTrace.getState().answer).toBe('allowed');
      expect(choice('settings.serverTraceAlways')).toBeChecked();

      fireEvent.click(choice('settings.serverTraceNever'));
      expect(useServerTrace.getState().answer).toBe('declined');

      fireEvent.click(choice('settings.serverTraceAsk'));
      expect(useServerTrace.getState().answer).toBeNull();
    });

    it('keeps the choice while an answer is kept, so it can always be changed', async () => {
      useServerTrace.setState({ answer: 'declined' });
      render(<PrivacyTab />);
      await act(async () => {});
      expect(choice('settings.serverTraceNever')).toBeChecked();
    });

    it('says that the choice also covers a photo that Ask AI measures, while Ask AI is there', async () => {
      trace.door = true;
      render(<PrivacyTab />);
      await screen.findByRole('radiogroup', { name: 'settings.serverTrace' });
      expect(screen.queryByText('settings.serverTraceAskAi')).not.toBeInTheDocument();

      act(() => useAskAiStore.setState({ available: true }));

      expect(screen.getByText('settings.serverTraceAskAi')).toBeInTheDocument();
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
