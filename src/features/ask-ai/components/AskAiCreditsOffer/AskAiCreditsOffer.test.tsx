import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { AskAiCreditsOffer } from './AskAiCreditsOffer';

vi.mock('@/shared/analytics/posthog/trackEvent', () => ({
  trackEvent: vi.fn(),
  getDeviceType: () => 'desktop',
}));

const NOT_YET = /^Credits are not on sale yet, and you paid nothing\./;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(trackEvent).mockClear();
  useAskAiPrefs.setState({ creditsWanted: false });
});

describe('AskAiCreditsOffer', () => {
  it('shows the pack, its price, and what a question of each model uses', () => {
    const { unmount } = render(<AskAiCreditsOffer source="rest" />);
    expect(screen.getByText('Keep asking with credits')).toBeInTheDocument();
    expect(
      screen.getByText(/^25 credits for \$5\. Each question uses 1 credit/)
    ).toBeInTheDocument();
    unmount();
    render(<AskAiCreditsOffer source="deep" />);
    expect(screen.queryByText('Keep asking with credits')).not.toBeInTheDocument();
    expect(
      screen.getByText(/Each question uses 2 credits\..*25 credits for \$5/)
    ).toBeInTheDocument();
  });

  it('says after Buy that nothing is on sale and nothing was paid, with the focus on that text', () => {
    render(<AskAiCreditsOffer source="rest" />);
    const buy = screen.getByRole('button', { name: 'Buy 25 credits' });
    buy.focus();
    fireEvent.click(buy);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(NOT_YET)).toHaveFocus();
    expect(localStorage.getItem('gridfinity:ask-ai-credits-wanted')).toBe('1');
  });

  it('keeps that text in each place, and takes no focus when another tab pressed Buy', () => {
    render(<AskAiCreditsOffer source="deep" />);
    localStorage.setItem('gridfinity:ask-ai-credits-wanted', '1');
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'gridfinity:ask-ai-credits-wanted' })
      );
    });
    expect(screen.getByText(NOT_YET)).not.toHaveFocus();
    render(<AskAiCreditsOffer source="rest" />);
    expect(screen.getAllByText(NOT_YET)).toHaveLength(2);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('counts the offer one time for each place in a session, and the press', () => {
    render(<AskAiCreditsOffer source="rest" />).unmount();
    render(<AskAiCreditsOffer source="rest" />).unmount();
    render(<AskAiCreditsOffer source="deep" />);
    fireEvent.click(screen.getByRole('button', { name: 'Buy 25 credits' }));
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
      ['ask_ai_credits', { step: 'offer', source: 'rest' }],
      ['ask_ai_credits', { step: 'offer', source: 'deep' }],
      ['ask_ai_credits', { step: 'buy', source: 'deep' }],
    ]);
  });

  it('counts no offer for a reader who pressed Buy before', () => {
    useAskAiPrefs.setState({ creditsWanted: true });
    render(<AskAiCreditsOffer source="rest" />);
    expect(trackEvent).not.toHaveBeenCalled();
  });
});
