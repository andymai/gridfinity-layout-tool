import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { showOffSettings } from '@/features/bin-designer/search/controlAvailability';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import { HelpModal } from './HelpModal';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string) => {
    if (key === 'help.title') return 'Help';
    if (key === 'common.close') return 'Close';
    return key;
  },
  useCurrentLocale: () => 'en',
}));

describe('HelpModal', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  it('renders without crashing when open', () => {
    const onClose = vi.fn();
    render(<HelpModal isOpen={true} onClose={onClose} />);
  });

  it('renders nothing when closed', () => {
    const onClose = vi.fn();
    const { container } = render(<HelpModal isOpen={false} onClose={onClose} />);
    expect(container.firstChild).toBeNull();
  });

  it('displays title when open', () => {
    const onClose = vi.fn();
    render(<HelpModal isOpen={true} onClose={onClose} />);
    expect(screen.getByText('Help')).toBeInTheDocument();
  });

  it('opens with the search field focused, ready to type', () => {
    render(<HelpModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByPlaceholderText('help.searchPlaceholder')).toHaveFocus();
  });

  it('links to the docs in a new tab, and keeps the link while searching', () => {
    render(<HelpModal isOpen={true} onClose={vi.fn()} />);
    const docs = screen.getByRole('link', { name: 'help.readDocs' });
    expect(docs).toHaveAttribute('href', '/docs');
    expect(docs).toHaveAttribute('target', '_blank');

    fireEvent.change(screen.getByPlaceholderText('help.searchPlaceholder'), {
      target: { value: 'rotate' },
    });
    expect(screen.getByRole('link', { name: 'help.readDocs' })).toBeInTheDocument();
  });

  it('switches between shortcuts and tips', () => {
    render(<HelpModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.getByText('help.commandPaletteTip')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'help.tipsInfo' }));
    expect(screen.queryByText('help.commandPaletteTip')).not.toBeInTheDocument();
  });

  it('finds the Ask AI shortcut in search once Ask AI turns on while Help is open', () => {
    useAskAiStore.setState({ available: false });
    render(<HelpModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('help.searchPlaceholder'), {
      target: { value: 'help.shortcut.askAi' },
    });
    expect(screen.queryByText('help.shortcut.askAi')).not.toBeInTheDocument();
    act(() => useAskAiStore.setState({ available: true }));
    expect(screen.getAllByText('help.shortcut.askAi').length).toBeGreaterThan(0);
    act(() => useAskAiStore.setState({ available: false }));
  });

  describe('Ask AI', () => {
    const ask = vi.fn();
    const frame = (): Promise<void> =>
      act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

    beforeEach(() => {
      ask.mockClear();
      useAskAiEntry.setState({ ask });
    });

    it('opens Ask AI from the bar after Help closes', async () => {
      const onClose = vi.fn();
      render(<HelpModal isOpen={true} onClose={onClose} />);
      fireEvent.click(screen.getByRole('button', { name: 'askAi.title' }));
      expect(onClose).toHaveBeenCalledOnce();
      expect(ask).not.toHaveBeenCalled();
      await frame();
      expect(ask).toHaveBeenCalledWith({ way: 'help', text: undefined });
    });

    it('gives Ask AI the search text when the search finds nothing', async () => {
      const onClose = vi.fn();
      render(<HelpModal isOpen={true} onClose={onClose} />);
      fireEvent.change(screen.getByPlaceholderText('help.searchPlaceholder'), {
        target: { value: '  zzqq no such thing ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'help.askAiWithQuery' }));
      await frame();
      expect(onClose).toHaveBeenCalledOnce();
      expect(ask).toHaveBeenCalledWith({ way: 'help', text: 'zzqq no such thing' });
    });

    it('shows no way in to Ask AI while Ask AI does not show', () => {
      useAskAiEntry.setState({ ask: null });
      render(<HelpModal isOpen={true} onClose={vi.fn()} />);
      expect(screen.queryByRole('button', { name: 'askAi.title' })).not.toBeInTheDocument();
      fireEvent.change(screen.getByPlaceholderText('help.searchPlaceholder'), {
        target: { value: 'zzqq no such thing' },
      });
      expect(screen.getByText('help.openCommandPaletteWithQuery')).toBeInTheDocument();
      expect(screen.queryByText('help.askAiWithQuery')).not.toBeInTheDocument();
    });
  });

  it('clears a search on Escape before it closes the dialog', () => {
    const onClose = vi.fn();
    render(<HelpModal isOpen={true} onClose={onClose} />);
    const search = screen.getByPlaceholderText('help.searchPlaceholder');

    fireEvent.change(search, { target: { value: 'rotate' } });
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(search, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('a setting of another page', () => {
    const row = (title: string): HTMLElement => {
      const found = screen.getByText(title).closest<HTMLElement>('.rounded-lg');
      if (!found) throw new Error(`no row for ${title}`);
      return found;
    };
    const search = (value: string): void =>
      void fireEvent.change(screen.getByPlaceholderText('help.searchPlaceholder'), {
        target: { value },
      });

    it('shows with the way to it and a button', () => {
      render(<HelpModal isOpen={true} onClose={vi.fn()} />);
      search('hinge');
      const attachment = within(row('binDesigner.lid.attachment'));
      expect(
        attachment.getByText('toolSwitcher.binDesigner › binDesigner.group.top')
      ).toBeVisible();
      expect(attachment.getByRole('button', { name: 'help.goTo' })).toBeEnabled();
    });

    it('says why it is off, where the open bin tells', () => {
      window.history.replaceState(null, '', '/designer');
      const stop = showOffSettings(
        () => (id) => (id === 'opt-lid-attachment' ? { reason: 'Turn on Lid first' } : null)
      );
      render(<HelpModal isOpen={true} onClose={vi.fn()} />);
      search('hinge');
      expect(
        within(row('binDesigner.lid.attachment')).getByText('Turn on Lid first')
      ).toBeVisible();
      stop();
      window.history.replaceState(null, '', '/');
    });
  });
});
