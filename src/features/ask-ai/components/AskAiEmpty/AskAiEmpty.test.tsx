import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { CheckFinding } from '@/agent/contract';
import { trackEvent } from '@/shared/analytics/posthog/trackEvent';
import type { AskAiAdapter } from '@/features/ask-ai/adapter';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { AskAiEmpty } from './AskAiEmpty';

vi.mock('@/shared/analytics/posthog/trackEvent', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  trackEvent: vi.fn(),
}));

beforeEach(() => {
  localStorage.clear();
  useAskAiPrefs.setState({ readsAlways: false, readsChat: false });
});

describe('AskAiEmpty', () => {
  it('says what Ask AI does here, and asks for a change', () => {
    const onStart = vi.fn();
    render(<AskAiEmpty mode="layout" onStart={onStart} />);
    expect(screen.getByRole('heading', { name: 'Ask about this layout' })).toBeInTheDocument();
    expect(screen.getByText('Try')).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    const text = 'Fill the empty space in this drawer with plain bins.';
    fireEvent.click(screen.getByRole('button', { name: text }));
    expect(onStart).toHaveBeenCalledWith(text, 'fillRest');
  });

  it('asks for bins in the open layout when the drawer is empty', () => {
    const onStart = vi.fn();
    const adapter: AskAiAdapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      situation: { subscribe: () => () => undefined, get: () => 'empty' },
    };
    render(<AskAiEmpty mode="layout" adapter={adapter} onStart={onStart} />);
    const text = 'Add bins for pens, screws and tape to this layout.';
    fireEvent.click(screen.getByRole('button', { name: text }));
    expect(onStart).toHaveBeenCalledWith(text, 'fill');
  });

  it('opens a page of the docs beside the app, and asks nothing', () => {
    const onStart = vi.fn();
    render(<AskAiEmpty mode="layout" onStart={onStart} />);
    const link = screen.getByRole('link', { name: 'How to use the margin around the grid' });
    expect(link).toHaveAttribute(
      'href',
      '/docs/layouts/drawer-setup#use-the-margin-around-the-grid'
    );
    expect(link).toHaveAttribute('target', '_blank');
    fireEvent.click(link);
    expect(onStart).not.toHaveBeenCalled();
    expect(trackEvent).toHaveBeenCalledWith('ask_ai_docs_opened', {
      link: 'margin',
      tool: 'layout',
    });
  });

  it('shows only pages of the docs, with no empty row, on a layout with no room for a bin', () => {
    const adapter: AskAiAdapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      situation: {
        subscribe: () => () => undefined,
        get: () => 'default',
        fits: (id) => id !== 'add' && id !== 'fillRest',
      },
    };
    render(<AskAiEmpty mode="layout" adapter={adapter} onStart={vi.fn()} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Try')).toBeInTheDocument();
  });

  it('fits the heading and the starters to the tool on screen', () => {
    const { rerender } = render(<AskAiEmpty mode="designer" onStart={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Ask about this bin' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add a finger scoop to this bin.' })
    ).toBeInTheDocument();
    rerender(<AskAiEmpty mode="baseplate" onStart={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Ask about this baseplate' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add magnet holes to this baseplate.' })
    ).toBeInTheDocument();
  });

  it('offers a fix with the count that the checks found, and runs the checks with it', async () => {
    const onStart = vi.fn();
    const found: CheckFinding[] = [
      { code: 'binsOverlap', severity: 'problem', count: 2 },
      { code: 'binTooTall', severity: 'problem', count: 1 },
    ];
    const adapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      check: () => Promise.resolve(found),
    };
    render(<AskAiEmpty mode="layout" adapter={adapter} onStart={onStart} />);
    const fix = 'Fix 2 problems in this layout.';
    fireEvent.click(await screen.findByRole('button', { name: fix }, { timeout: 3000 }));
    expect(onStart).toHaveBeenCalledWith(`/check ${fix}`, 'fix');
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('holds the places of the rows with three empty ones while the first checks run', async () => {
    let answer: (found: CheckFinding[]) => void = () => undefined;
    const check = vi.fn(() => new Promise<CheckFinding[]>((resolve) => (answer = resolve)));
    const adapter: AskAiAdapter = { place: () => 'app/layout', openDesign: () => null, check };
    const { container } = render(<AskAiEmpty mode="layout" adapter={adapter} onStart={vi.fn()} />);
    const empty = container.querySelectorAll('ul[aria-hidden="true"] > li');
    expect(empty).toHaveLength(3);
    for (const row of empty) {
      expect(row).toHaveTextContent('');
      expect(row.firstElementChild).toHaveClass('min-h-12', 'motion-reduce:animate-none');
    }
    expect(container.querySelectorAll('ul button, ul a')).toHaveLength(0);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    await vi.waitFor(() => expect(check).toHaveBeenCalledOnce());
    await act(async () => answer([]));
    expect(container.querySelector('ul[aria-hidden="true"]')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('says that it reads only what the reader allows, and asks first again on request', () => {
    const { rerender } = render(<AskAiEmpty mode="layout" onStart={vi.fn()} />);
    expect(
      screen.getByText('Ask AI reads your layouts, designs and settings only after you allow it.')
    ).toBeInTheDocument();
    useAskAiPrefs.getState().allowReadsAlways();
    rerender(<AskAiEmpty mode="layout" onStart={vi.fn()} />);
    expect(
      screen.getByText('Ask AI reads your layouts, designs and settings without asking.')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ask first' }));
    expect(useAskAiPrefs.getState().readsAlways).toBe(false);
    expect(screen.getByText(/only after you allow it/)).toBeInTheDocument();
  });

  it("follows Always allow and Ask first from another tab, and keeps this chat's choice", () => {
    useAskAiPrefs.getState().allowReadsForChat();
    render(<AskAiEmpty mode="layout" onStart={vi.fn()} />);
    act(() => {
      localStorage.setItem('gridfinity:ask-ai-reads-always', '1');
      window.dispatchEvent(new StorageEvent('storage', { key: 'gridfinity:ask-ai-reads-always' }));
    });
    expect(screen.getByRole('button', { name: 'Ask first' })).toBeInTheDocument();
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(screen.queryByRole('button', { name: 'Ask first' })).not.toBeInTheDocument();
    expect(useAskAiPrefs.getState().readsChat).toBe(true);
  });

  it('takes no starter while Ask AI rests', () => {
    render(<AskAiEmpty mode="layout" onStart={vi.fn()} disabled />);
    for (const starter of screen.getAllByRole('button')) expect(starter).toBeDisabled();
  });
});
