import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MobileHelpModal } from './MobileHelpModal';
import { trackHelpSearchJump } from '@/shared/analytics/posthog/events';
import { resetAllStores } from '@/test/testUtils';

vi.mock('@/shared/analytics/posthog/events', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  trackHelpSearchJump: vi.fn(),
}));

vi.mock('@/i18n', () => ({
  useTranslation: () => (key: string, vars?: Record<string, string>) => {
    if (key === 'mobile.help') return 'Mobile Help';
    if (key === 'common.close') return 'Close';
    if (key === 'help.searchPlaceholder') return 'Search shortcuts and features...';
    if (key === 'help.noResultsFor' && vars) return `No matches for "${vars.query}"`;
    if (key === 'help.searchResultsAriaLabel') return 'Search results';
    return key;
  },
  useCurrentLocale: () => 'en',
}));

describe('MobileHelpModal', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('renders without crashing when open', () => {
    const onClose = vi.fn();
    render(<MobileHelpModal isOpen={true} onClose={onClose} />);
  });

  it('renders nothing when closed', () => {
    const onClose = vi.fn();
    const { container } = render(<MobileHelpModal isOpen={false} onClose={onClose} />);
    expect(container.firstChild).toBeNull();
  });

  it('displays title when open', () => {
    const onClose = vi.fn();
    render(<MobileHelpModal isOpen={true} onClose={onClose} />);
    expect(screen.getByText('Mobile Help')).toBeInTheDocument();
  });

  it('takes the focus when it opens, and keeps Tab inside', () => {
    render(
      <>
        <button type="button">Behind</button>
        <MobileHelpModal isOpen={true} onClose={vi.fn()} />
      </>
    );
    const dialog = screen.getByRole('dialog', { name: 'Mobile Help' });
    expect(dialog).toHaveFocus();

    const first = screen.getByRole('link', { name: 'help.readDocs' });
    const last = screen.getByPlaceholderText('Search shortcuts and features...');
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(first).toHaveFocus();
  });

  it('links to the docs beside the close button', () => {
    render(<MobileHelpModal isOpen={true} onClose={vi.fn()} />);
    const docs = screen.getByRole('link', { name: 'help.readDocs' });
    expect(docs).toHaveAttribute('href', '/docs');
    expect(docs).toHaveAttribute('target', '_blank');
  });

  it('shows the search input', () => {
    const onClose = vi.fn();
    render(<MobileHelpModal isOpen={true} onClose={onClose} />);
    expect(screen.getByPlaceholderText('Search shortcuts and features...')).toBeInTheDocument();
  });

  it('hides the gesture sections and shows results when typing', () => {
    const onClose = vi.fn();
    render(<MobileHelpModal isOpen={true} onClose={onClose} />);

    const input = screen.getByPlaceholderText('Search shortcuts and features...');
    fireEvent.change(input, { target: { value: 'bed size' } });

    // The "Drawing & selection" section is hidden when searching.
    expect(screen.queryByText('mobile.help.drawingSelection')).toBeNull();
    // ...and the results list is rendered (matched by its aria-label).
    expect(screen.getByLabelText('Search results')).toBeInTheDocument();
  });

  it('shows the no-results message when no matches', () => {
    const onClose = vi.fn();
    render(<MobileHelpModal isOpen={true} onClose={onClose} />);

    const input = screen.getByPlaceholderText('Search shortcuts and features...');
    fireEvent.change(input, { target: { value: 'xyznonexistent' } });

    expect(screen.getByText('No matches for "xyznonexistent"')).toBeInTheDocument();
  });

  it.each([
    ['binDesigner.lid.attachment', 'toolSwitcher.binDesigner › binDesigner.group.top'],
    ['baseplate.cornerRadius', 'toolSwitcher.baseplateGenerator › baseplate.sectionBase'],
    ['help.target.drawerSize.title', 'toolSwitcher.layout'],
  ])('closes, and goes to %s', (title, path) => {
    const onClose = vi.fn();
    render(<MobileHelpModal isOpen={true} onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText('Search shortcuts and features...'), {
      target: { value: title },
    });
    const row = screen.getByText(title).closest('li');
    if (!row) throw new Error(`no row for ${title}`);
    expect(within(row).getByText(path)).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('button', { name: 'help.goTo' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(trackHelpSearchJump).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      title,
      [...(row.parentElement?.children ?? [])].indexOf(row)
    );
  });

  it('gives a result with no place to open its path and no button', () => {
    render(<MobileHelpModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText('Search shortcuts and features...'), {
      target: { value: 'binDesigner.savedDesigns' },
    });
    const row = screen.getByText('binDesigner.savedDesigns').closest('li');
    if (!row) throw new Error('no row for the saved designs');
    expect(within(row).getByText('toolSwitcher.binDesigner')).toBeInTheDocument();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('clears the search query when the modal is closed (no stale filter on reopen)', () => {
    const onClose = vi.fn();
    const { rerender } = render(<MobileHelpModal isOpen={true} onClose={onClose} />);

    const input = screen.getByPlaceholderText<HTMLInputElement>('Search shortcuts and features...');
    fireEvent.change(input, { target: { value: 'bed size' } });
    expect(input.value).toBe('bed size');

    // Trigger the X close button — the handler should clear search first.
    fireEvent.click(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalled();

    rerender(<MobileHelpModal isOpen={true} onClose={onClose} />);
    const reopenedInput = screen.getByPlaceholderText<HTMLInputElement>(
      'Search shortcuts and features...'
    );
    expect(reopenedInput.value).toBe('');
  });
});
