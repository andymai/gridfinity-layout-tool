import { describe, it, expect, onTestFinished, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PHONE_ACTIONS, REDO_GIVES_WAY } from '@/shared/utils/phoneHeader';
import type * as Posthog from '@/shared/analytics/posthog';
import { useViewStore } from '@/core/store/view';
import { MobileHeader } from './MobileHeader';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog', async (original) => ({
  ...(await original<typeof Posthog>()),
  trackEvent,
}));

vi.mock('@/core/store/layout', () => ({
  useLayoutStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      layout: { name: 'Test Layout' },
      setName: vi.fn(),
    }),
}));

vi.mock('@/core/store', () => ({
  useHistoryStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      canUndo: false,
      canRedo: false,
      undo: vi.fn(),
      redo: vi.fn(),
    }),
  useMobileStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      toggleMobilePanel: vi.fn(),
    }),
}));

const collab = vi.hoisted(() => ({ on: false }));
vi.mock('@/shared/hooks/useCollabMode', () => ({
  useCollabMode: () => ({ isCollaborative: collab.on }),
}));

vi.mock('@/shell/Collab/PresenceAvatars', () => ({
  PresenceAvatars: () => {
    throw new Error('Failed to fetch dynamically imported module');
  },
}));

vi.mock('@/shared/components/ToolSwitcher', () => ({
  ToolSwitcher: () => <div data-testid="tool-switcher" />,
}));

function actionsRow(redo: HTMLElement): HTMLElement | null {
  let row = redo.parentElement;
  while (row && !row.classList.contains(PHONE_ACTIONS)) row = row.parentElement;
  return row;
}

describe('MobileHeader', () => {
  it('stays up when the avatars of other people do not load', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    collab.on = true;
    onTestFinished(() => {
      collab.on = false;
      logged.mockRestore();
    });
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus="idle" />);
    await waitFor(() => expect(logged).toHaveBeenCalled());
    expect(screen.getByTestId('tool-switcher')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('links to the docs in a new tab', () => {
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus="idle" />);
    const docs = screen.getByText('header.docs').closest('a');
    expect(docs).toHaveAttribute('href', '/docs');
    expect(docs).toHaveAttribute('target', '_blank');
  });

  it('renders the GitHub link', () => {
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus="idle" />);
    const githubLink = screen.getByText('sidebar.github');
    expect(githubLink.closest('a')).toHaveAttribute(
      'href',
      'https://github.com/andymai/gridfinity-layout-tool'
    );
  });

  it('renders the tip link, and records a click', () => {
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus="idle" />);
    fireEvent.click(screen.getByText('sidebar.tip'));
    expect(trackEvent).toHaveBeenCalledWith('kofi_clicked', { source: 'mobile_header' });
  });

  it.each([
    ['saving', 'header.saving'],
    ['saved', 'header.saved'],
    ['error', 'header.saveFailed'],
  ] as const)('names the %s save status for screen readers', (saveStatus, label) => {
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus={saveStatus} />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', label);
  });

  it('lets Redo give way to Ask AI on the narrowest phones', () => {
    render(
      <MobileHeader
        onMenuClick={vi.fn()}
        saveStatus="idle"
        AskAiButton={() => <button type="button">Ask AI</button>}
      />
    );
    const redo = screen.getByRole('button', { name: 'mobile.header.nothingToRedo' });
    expect(redo).toHaveClass(REDO_GIVES_WAY);
    expect(actionsRow(redo)).toContainElement(screen.getByRole('button', { name: 'Ask AI' }));
    expect(screen.getByRole('button', { name: 'mobile.header.nothingToUndo' })).not.toHaveClass(
      REDO_GIVES_WAY
    );
  });

  it('shows the layout name only where its part of the bar has room for it', () => {
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus="idle" />);
    const name = screen.getByText('Test Layout');
    expect(name).toHaveClass('hidden', '@min-[4rem]:block');
    expect(name.closest('.\\@container')).toContainElement(
      screen.getByRole('button', { name: 'mobile.header.openLayoutsPanel' })
    );
  });

  it('shows no save status while idle', () => {
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus="idle" />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('swaps the layout name for a text field on long press', () => {
    // Rename is the context-menu path here; a plain tap opens the layouts
    // panel instead, which is why this name is not click-to-edit.
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus="idle" />);

    fireEvent.contextMenu(screen.getByText('Test Layout'));

    expect(screen.getByRole('textbox')).toHaveValue('Test Layout');
  });

  it('has the export button only for the screens that hide the bottom bar', () => {
    render(<MobileHeader onMenuClick={vi.fn()} saveStatus="idle" />);
    const button = screen.getByRole('button', { name: 'layoutExport.button' });
    expect(button.parentElement).toHaveClass('bottom-nav-fallback');

    fireEvent.click(button);
    expect(useViewStore.getState().layoutExportOpen).toBe(true);
  });
});
