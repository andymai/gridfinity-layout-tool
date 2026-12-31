import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { HeaderSupportLinks } from './HeaderSupportLinks';

// Mock i18n
const app = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/i18n', async () => ({
  ...(await import('@/test/mocks/i18nEcho')),
  useCurrentLocale: () => app.locale,
}));

vi.mock('@/shared/components/LanguageSelector', () => ({
  LanguageSelector: ({ iconOnly }: { iconOnly?: boolean }) => (
    <div data-testid="language-selector" data-icon-only={String(iconOnly ?? false)} />
  ),
}));

const fit = vi.hoisted(() => ({ form: 0 }));
vi.mock('@/shared/hooks/useHeaderFit', () => ({
  useHeaderFit: () => ({ part: () => {}, form: fit.form }),
}));

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog', () => ({ trackEvent }));

const mockAddToast = vi.fn();
vi.mock('@/core/store/toast', () => ({
  useToastStore: {
    getState: () => ({ addToast: mockAddToast }),
  },
}));

const GITHUB = 'https://github.com/andymai/gridfinity-layout-tool';
const REDDIT = 'https://www.reddit.com/r/gridfinity/';

function barAt(form: number): void {
  fit.form = form;
  render(<HeaderSupportLinks askAi={<button type="button">Ask AI</button>} />);
}

describe('HeaderSupportLinks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    fit.form = 0;
    app.locale = 'en';
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    useAskAiEntry.setState({ ask: null });
  });

  it('puts the bar in the order help, community, app, Ko-fi', () => {
    barAt(0);
    const order = [
      ...document.body.querySelectorAll<HTMLElement>(
        'button, a, [data-testid="language-selector"]'
      ),
    ].map((el) => el.getAttribute('aria-label') ?? el.dataset.testid ?? el.textContent);
    expect(order).toEqual([
      'Ask AI',
      'header.openDocs',
      'header.helpAndShortcuts',
      'header.sendFeedback',
      'header.starOnGithubLong',
      'common.redditCommunityAria',
      'language-selector',
      'sidebar.openSettings',
      'header.supportOnKofi',
    ]);
  });

  it('shows each label and no menu while the row has room', () => {
    barAt(0);
    expect(screen.getByRole('link', { name: 'header.openDocs' })).toHaveTextContent('header.docs');
    expect(screen.getByText('header.docs')).not.toHaveClass('hidden');
    expect(screen.getByLabelText('header.helpAndShortcuts')).toHaveTextContent('header.help');
    expect(screen.getByLabelText('header.sendFeedback')).toHaveTextContent('header.sendFeedback');
    expect(screen.getByLabelText('header.supportOnKofi')).toHaveTextContent('header.supportOnKofi');
    expect(screen.getByTestId('language-selector')).toHaveAttribute('data-icon-only', 'false');
    expect(screen.queryByLabelText('header.moreLinks')).toBeNull();
  });

  it('opens the docs, GitHub and r/gridfinity as real links in a new tab', () => {
    barAt(0);
    const docs = screen.getByRole('link', { name: 'header.openDocs' });
    expect(docs).toHaveAttribute('href', '/docs');
    expect(docs).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: 'header.starOnGithubLong' })).toHaveAttribute(
      'href',
      GITHUB
    );
    const reddit = screen.getByRole('link', { name: 'common.redditCommunityAria' });
    expect(reddit).toHaveAttribute('href', REDDIT);
    fireEvent.click(reddit);
    expect(trackEvent).toHaveBeenCalledWith('reddit_link_clicked', { source: 'header' });
  });

  it('gives up room one part at a time, in a set order', () => {
    const seen: string[] = [];
    for (let form = 0; form < 8; form++) {
      fit.form = form;
      const { unmount } = render(<HeaderSupportLinks />);
      seen.push(
        [
          screen.queryByLabelText('header.sendFeedback')?.textContent === 'header.sendFeedback'
            ? 'Feedback'
            : '',
          screen.getByTestId('language-selector').dataset.iconOnly === 'false' ? 'code' : '',
          screen.getByLabelText('header.helpAndShortcuts').textContent === 'header.help'
            ? 'Help'
            : '',
          screen.getByLabelText('header.supportOnKofi').textContent,
          screen.queryByRole('link', { name: 'header.starOnGithubLong' }) ? 'links' : 'menu',
          screen.getByText('header.docs').classList.contains('hidden') ? '' : 'Docs',
        ].join(' ')
      );
      unmount();
    }
    expect(seen).toEqual([
      'Feedback code Help header.supportOnKofi links Docs',
      ' code Help header.supportOnKofi links Docs',
      '  Help header.supportOnKofi links Docs',
      '   header.supportOnKofi links Docs',
      '   Ko-fi links Docs',
      '   Ko-fi menu Docs',
      '   Ko-fi menu ',
      '    menu ',
    ]);
  });

  it('lists in the menu only the three links that left the bar', () => {
    useAskAiEntry.setState({ ask: vi.fn() });
    barAt(5);
    expect(screen.queryByLabelText('header.sendFeedback')).toBeNull();
    const trigger = screen.getByLabelText('header.moreLinks');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'header.sendFeedback',
      'header.starOnGithubLong',
      'common.redditCommunity',
    ]);
    expect(screen.getByText('header.starOnGithubLong').closest('a')).toHaveAttribute(
      'href',
      GITHUB
    );
    expect(screen.getByText('common.redditCommunity').closest('a')).toHaveAttribute('href', REDDIT);

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it('lets its row take the room that is left, at each form but the last', () => {
    barAt(6);
    expect(document.querySelector('[data-fit-open]')).not.toBeNull();
    cleanup();
    barAt(7);
    expect(document.querySelector('[data-fit-open]')).toBeNull();
  });

  it('opens settings via the global event', () => {
    const dispatch = vi.spyOn(window, 'dispatchEvent');
    barAt(0);
    fireEvent.click(screen.getByLabelText('sidebar.openSettings'));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: 'open-settings-modal' }));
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

  describe('the Ko-fi help text', () => {
    const KOFI = ['https://ko-fi.com/andyaragon', '_blank', 'noopener,noreferrer'];
    const kofi = (): HTMLElement => screen.getByRole('button', { name: 'header.supportOnKofi' });

    it('shows before the first visit in another language, and records no Ko-fi click yet', () => {
      app.locale = 'de';
      const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
      render(<HeaderSupportLinks />);

      fireEvent.click(kofi());

      expect(screen.getByText('kofiHelp.text')).toBeInTheDocument();
      expect(openSpy).not.toHaveBeenCalled();
      expect(trackEvent.mock.calls).toEqual([['kofi_help_shown', { locale: 'de' }]]);
    });

    it('goes on to Ko-fi, and opens Ko-fi at once from then on', () => {
      app.locale = 'de';
      const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
      render(<HeaderSupportLinks />);

      fireEvent.click(kofi());
      fireEvent.click(screen.getByText('kofiHelp.continue'));
      expect(openSpy.mock.calls).toEqual([KOFI]);
      expect(trackEvent).toHaveBeenLastCalledWith('kofi_clicked', { source: 'header' });
      expect(screen.queryByText('kofiHelp.text')).toBeNull();

      fireEvent.click(kofi());
      expect(openSpy.mock.calls).toEqual([KOFI, KOFI]);
      expect(screen.queryByText('kofiHelp.text')).toBeNull();
    });

    it('tells assistive technology that the button opened something', () => {
      app.locale = 'de';
      render(<HeaderSupportLinks />);
      expect(kofi()).not.toHaveAttribute('aria-expanded');
      fireEvent.click(kofi());
      expect(kofi()).toHaveAttribute('aria-expanded', 'true');
    });

    it('closes when the compact menu opens, and shows again from the menu', () => {
      app.locale = 'de';
      render(<HeaderSupportLinks compact />);
      const more = screen.getByRole('button', { name: 'header.moreLinks' });
      const pick = (): void => {
        fireEvent.click(more);
        expect(screen.queryByText('kofiHelp.text')).toBeNull();
        fireEvent.click(screen.getByRole('menuitem', { name: 'header.supportOnKofi' }));
        expect(screen.getByText('kofiHelp.text')).toBeInTheDocument();
      };

      pick();
      pick();
    });

    it('shows again after a maker closed it without going on', () => {
      app.locale = 'de';
      const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
      render(<HeaderSupportLinks />);

      fireEvent.click(kofi());
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByText('kofiHelp.text')).toBeNull();

      fireEvent.click(kofi());
      expect(screen.getByText('kofiHelp.text')).toBeInTheDocument();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it('closes on a second click of the button, and records it as shown once', () => {
      app.locale = 'de';
      render(<HeaderSupportLinks />);
      fireEvent.click(kofi());
      fireEvent.click(kofi());
      expect(screen.queryByText('kofiHelp.text')).toBeNull();
      expect(trackEvent).toHaveBeenCalledOnce();
    });

    it('shows from the menu of a narrow header too', () => {
      app.locale = 'de';
      render(<HeaderSupportLinks compact />);
      fireEvent.click(screen.getByLabelText('header.moreLinks'));
      fireEvent.click(screen.getByRole('menuitem', { name: 'header.supportOnKofi' }));
      expect(screen.getByText('kofiHelp.text')).toBeInTheDocument();
    });
  });

  describe('compact', () => {
    it('puts the Ask AI toggle first, and lists Ask AI in the menu above the docs', () => {
      const ask = vi.fn();
      useAskAiEntry.setState({ ask });
      render(<HeaderSupportLinks compact askAi={<button type="button">Ask AI</button>} />);
      expect(document.body.querySelector('button')).toHaveTextContent('Ask AI');

      fireEvent.click(screen.getByLabelText('header.moreLinks'));
      const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
      expect(items.indexOf('askAi.title')).toBe(items.indexOf('header.docs') - 1);
      fireEvent.click(screen.getByRole('menuitem', { name: 'askAi.title' }));
      expect(ask).toHaveBeenCalledWith({ way: 'menu' });
    });

    it('leaves Ask AI out of the menu while it does not show', () => {
      render(<HeaderSupportLinks compact />);
      fireEvent.click(screen.getByLabelText('header.moreLinks'));
      expect(screen.getByRole('menuitem', { name: 'header.docs' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'askAi.title' })).toBeNull();
    });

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
