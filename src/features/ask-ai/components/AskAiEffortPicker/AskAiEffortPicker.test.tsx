import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { AskAiEffortPicker } from './AskAiEffortPicker';

vi.mock('@/shared/analytics/posthog/trackEvent', () => ({
  trackEvent: vi.fn(),
  getDeviceType: () => 'desktop',
}));

const picker = (): HTMLElement => screen.getByRole('button', { name: 'Effort: Standard' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 2) });
  sessionStorage.clear();
  useAskAiPrefs.setState({ creditsWanted: false });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('AskAiEffortPicker', () => {
  it('opens on Standard, which is free, with the focus in the dialog', () => {
    render(<AskAiEffortPicker />);
    fireEvent.click(picker());
    expect(screen.getByRole('dialog', { name: 'Effort' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Standard' })).toHaveFocus();
    expect(screen.getByText('Free. Good for most questions.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Buy 25 credits' })).not.toBeInTheDocument();
  });

  it('shows the offer for Deep, and keeps Standard after it closes', () => {
    render(<AskAiEffortPicker />);
    fireEvent.click(picker());
    fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
    expect(screen.getByRole('button', { name: 'Buy 25 credits' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Deep' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(picker()).toHaveFocus();
    fireEvent.click(picker());
    expect(screen.getByRole('radio', { name: 'Standard' })).toBeChecked();
  });

  it('sends no question of the form around it', () => {
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <AskAiEffortPicker />
      </form>
    );
    fireEvent.click(picker());
    fireEvent.click(screen.getByRole('radio', { name: 'Deep' }));
    fireEvent.click(screen.getByRole('button', { name: 'Buy 25 credits' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('is gone after the offer ends', () => {
    vi.setSystemTime(Date.UTC(2027, 0, 16));
    const { container } = render(<AskAiEffortPicker />);
    expect(container).toBeEmptyDOMElement();
  });
});
