import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { HeaderSupportLinks } from './HeaderSupportLinks';

// Mock i18n
vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

vi.mock('@/shared/components/LanguageSelector', () => ({
  LanguageSelector: () => <div data-testid="language-selector" />,
}));

vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
}));

const mockAddToast = vi.fn();
vi.mock('@/core/store/toast', () => ({
  useToastStore: {
    getState: () => ({ addToast: mockAddToast }),
  },
}));

describe('HeaderSupportLinks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('renders language selector', () => {
    render(<HeaderSupportLinks />);
    expect(screen.getByTestId('language-selector')).toBeInTheDocument();
  });

  it('renders feedback button', () => {
    render(<HeaderSupportLinks />);
    expect(screen.getByLabelText('header.sendFeedback')).toBeInTheDocument();
  });

  it('renders help button, with its label from xl', () => {
    render(<HeaderSupportLinks />);
    expect(screen.getByLabelText('header.helpAndShortcuts')).toBeInTheDocument();
    expect(screen.getByText('header.help')).toHaveClass('hidden', 'xl:inline');
  });

  it('shows the docs icon in the bar on desktop, and its label from 2xl', () => {
    render(<HeaderSupportLinks />);
    const docs = screen.getByRole('link', { name: 'header.openDocs' });
    expect(docs).toHaveAttribute('href', '/docs');
    expect(docs).toHaveAttribute('target', '_blank');
    expect(docs).toHaveClass('hidden', 'lg:inline-flex');
    expect(docs).not.toHaveClass('inline-flex');
    expect(screen.getByText('header.docs')).toHaveClass('hidden', '2xl:inline');
  });

  it('keeps the Feedback label for the widest screens, where the docs label also fits', () => {
    render(<HeaderSupportLinks />);
    expect(screen.getByLabelText('header.sendFeedback')).toHaveTextContent('header.sendFeedback');
    expect(screen.getByLabelText('header.sendFeedback').querySelector('span')).toHaveClass(
      'hidden',
      'min-[1680px]:inline'
    );
  });

  it('renders the settings cog and opens settings via the global event (#4034)', () => {
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    render(<HeaderSupportLinks />);
    fireEvent.click(screen.getByLabelText('sidebar.openSettings'));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'open-settings-modal' }));
  });

  it('renders Ko-fi support button', () => {
    render(<HeaderSupportLinks />);
    expect(screen.getByLabelText('header.supportOnKofi')).toBeInTheDocument();
  });

  it('keeps the outbound links out of the bar until the overflow is opened', () => {
    render(<HeaderSupportLinks />);
    expect(screen.queryByText('header.starOnGithubLong')).not.toBeInTheDocument();
    expect(screen.queryByText('common.redditCommunity')).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'header.docs' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('header.moreLinks')).toHaveAttribute('aria-expanded', 'false');
  });

  it('renders Docs, GitHub and r/gridfinity as real links inside the overflow', () => {
    render(<HeaderSupportLinks />);

    fireEvent.click(screen.getByLabelText('header.moreLinks'));

    expect(screen.getByRole('menuitem', { name: 'header.docs' })).toHaveAttribute('href', '/docs');
    expect(screen.getByText('header.starOnGithubLong').closest('a')).toHaveAttribute(
      'href',
      'https://github.com/andymai/gridfinity-layout-tool'
    );
    expect(screen.getByText('common.redditCommunity').closest('a')).toHaveAttribute(
      'href',
      'https://www.reddit.com/r/gridfinity/'
    );
  });

  it('lists Ask AI above the docs while Ask AI shows, and opens it from there', () => {
    const ask = vi.fn();
    useAskAiEntry.setState({ ask });
    render(<HeaderSupportLinks />);
    fireEvent.click(screen.getByLabelText('header.moreLinks'));
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items.indexOf('askAi.title')).toBe(items.indexOf('header.docs') - 1);
    fireEvent.click(screen.getByRole('menuitem', { name: 'askAi.title' }));
    expect(ask).toHaveBeenCalledWith({ way: 'menu' });
    useAskAiEntry.setState({ ask: null });
  });

  it('leaves Ask AI out of the overflow while it does not show', () => {
    render(<HeaderSupportLinks />);
    fireEvent.click(screen.getByLabelText('header.moreLinks'));
    expect(screen.getByRole('menuitem', { name: 'header.docs' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'askAi.title' })).not.toBeInTheDocument();
  });

  it('closes the overflow on a second click of the trigger', () => {
    render(<HeaderSupportLinks />);
    const trigger = screen.getByLabelText('header.moreLinks');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('header.starOnGithubLong')).not.toBeInTheDocument();
  });

  it('opens GitHub Issues on feedback click', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<HeaderSupportLinks />);

    fireEvent.click(screen.getByLabelText('header.sendFeedback'));

    expect(openSpy).toHaveBeenCalledWith(
      'https://github.com/andymai/gridfinity-layout-tool/issues',
      '_blank',
      'noopener,noreferrer'
    );
  });

  it('shows Ko-fi thank-you toast after feedback click', () => {
    vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<HeaderSupportLinks />);

    fireEvent.click(screen.getByLabelText('header.sendFeedback'));
    vi.advanceTimersByTime(1000);

    expect(mockAddToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'engagement.feedbackThankYou',
        type: 'success',
      })
    );
  });

  it('dispatches open-help-modal event on help click', () => {
    const handler = vi.fn();
    window.addEventListener('open-help-modal', handler);

    render(<HeaderSupportLinks />);
    fireEvent.click(screen.getByLabelText('header.helpAndShortcuts'));

    expect(handler).toHaveBeenCalledOnce();
    window.removeEventListener('open-help-modal', handler);
  });

  it('opens Ko-fi on support click', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    render(<HeaderSupportLinks />);

    fireEvent.click(screen.getByLabelText('header.supportOnKofi'));

    expect(openSpy).toHaveBeenCalledWith(
      'https://ko-fi.com/andyaragon',
      '_blank',
      'noopener,noreferrer'
    );
  });

  describe('compact', () => {
    it('leaves only the language selector and the overflow in the bar', () => {
      render(<HeaderSupportLinks compact />);
      expect(screen.getByTestId('language-selector')).toBeInTheDocument();
      expect(screen.getByLabelText('header.moreLinks')).toBeInTheDocument();
      expect(screen.queryByLabelText('header.sendFeedback')).toBeNull();
      expect(screen.queryByLabelText('header.helpAndShortcuts')).toBeNull();
      expect(screen.queryByLabelText('header.supportOnKofi')).toBeNull();
      expect(screen.queryByRole('link', { name: 'header.openDocs' })).toBeNull();
    });

    it('still reaches every action through the overflow', () => {
      render(<HeaderSupportLinks compact />);
      fireEvent.click(screen.getByLabelText('header.moreLinks'));

      expect(screen.getByRole('menuitem', { name: 'header.sendFeedback' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'header.helpAndShortcuts' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'header.supportOnKofi' })).toBeInTheDocument();
      expect(screen.getByText('header.starOnGithubLong')).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'header.docs' })).toHaveAttribute(
        'href',
        '/docs'
      );
    });

    it('dispatches the help event from the overflow', () => {
      const handler = vi.fn();
      window.addEventListener('open-help-modal', handler);
      render(<HeaderSupportLinks compact />);

      fireEvent.click(screen.getByLabelText('header.moreLinks'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'header.helpAndShortcuts' }));

      expect(handler).toHaveBeenCalledOnce();
      window.removeEventListener('open-help-modal', handler);
    });

    it('opens settings from the overflow', () => {
      const handler = vi.fn();
      window.addEventListener('open-settings-modal', handler);
      render(<HeaderSupportLinks compact />);

      fireEvent.click(screen.getByLabelText('header.moreLinks'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'sidebar.settings' }));

      expect(handler).toHaveBeenCalledOnce();
      window.removeEventListener('open-settings-modal', handler);
    });

    it('keeps the Ko-fi button in the bar, not in the menu, when asked', () => {
      render(<HeaderSupportLinks compact keepKofi />);
      expect(screen.getByLabelText('header.supportOnKofi')).toBeInTheDocument();

      fireEvent.click(screen.getByLabelText('header.moreLinks'));
      expect(screen.queryByRole('menuitem', { name: 'header.supportOnKofi' })).toBeNull();
      expect(screen.getByRole('menuitem', { name: 'header.helpAndShortcuts' })).toBeInTheDocument();
    });

    it('drops the language selector when asked, leaving it to Settings', () => {
      render(<HeaderSupportLinks compact showLanguage={false} />);
      expect(screen.queryByTestId('language-selector')).toBeNull();
      expect(screen.getByLabelText('header.moreLinks')).toBeInTheDocument();
    });
  });
});
