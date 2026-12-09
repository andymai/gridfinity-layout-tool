import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SavedChat } from '../../utils/chatHistory';
import { AskAiHistoryMenu } from './AskAiHistoryMenu';

const NOW = Date.UTC(2026, 11, 8, 12);
const chats: SavedChat[] = [
  { id: 'c', title: 'A bin for pens?', updatedAt: NOW - 30_000, bytes: 10 },
  { id: 'b', title: 'Plan a spice drawer', updatedAt: NOW - 3 * 3_600_000, bytes: 10 },
  { id: 'a', title: 'How deep is a 3u bin?', updatedAt: NOW - 2 * 86_400_000, bytes: 10 },
];

function setup(over: Partial<Parameters<typeof AskAiHistoryMenu>[0]> = {}) {
  const anchor = createRef<HTMLButtonElement>();
  const props = {
    chats,
    currentId: 'b',
    anchor,
    onOpen: vi.fn(),
    onDelete: vi.fn(() => Promise.resolve(true)),
    onClose: vi.fn(),
    ...over,
  };
  const view = render(
    <div>
      <button ref={anchor}>Title</button>
      <AskAiHistoryMenu {...props} />
      <button>Elsewhere</button>
    </div>
  );
  return { ...props, ...view };
}

// The focus goes into a menu on the frame after it shows.
const frame = (): Promise<void> =>
  act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  return () => vi.useRealTimers();
});

describe('AskAiHistoryMenu', () => {
  it('lists the chats in the order given, with their age, and marks the open one', () => {
    setup();
    const rows = screen.getAllByRole('menuitem').filter((item) => !item.getAttribute('aria-label'));
    expect(rows.map((row) => row.textContent)).toEqual([
      'A bin for pens?Just now',
      'Plan a spice drawer3h ago',
      'How deep is a 3u bin?2d ago',
      'Clear history',
    ]);
    expect(rows.map((row) => row.getAttribute('aria-current'))).toEqual([null, 'true', null, null]);
    expect(screen.getByText('Ask AI keeps your last 20 chats on this device.')).toBeInTheDocument();
  });

  it('opens the chat that the reader picks', () => {
    const { onOpen } = setup();
    fireEvent.click(screen.getByRole('menuitem', { name: /^How deep/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('asks before it deletes a chat, and goes back to the list on Cancel', async () => {
    const { onDelete } = setup();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete “Plan a spice drawer”' }));
    const menu = screen.getByRole('menu', { name: 'Delete this chat?' });
    expect(menu).toHaveTextContent('Plan a spice drawer');
    expect(menu).toHaveTextContent('You cannot undo this.');
    expect(screen.queryByRole('menuitem', { name: /^How deep/ })).not.toBeInTheDocument();
    await frame();
    expect(screen.getByRole('menuitem', { name: 'Cancel' })).toHaveFocus();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('menu', { name: 'Your chats' })).toBeInTheDocument();
    await frame();
    expect(screen.getByRole('menuitem', { name: /^A bin for pens/ })).toHaveFocus();
  });

  it('deletes the chat on Delete, then shows the list again', async () => {
    const { onDelete } = setup();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete “How deep is a 3u bin?”' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledExactlyOnceWith('a');
    await waitFor(() => expect(screen.getByRole('menu', { name: 'Your chats' })).toBeVisible());
  });

  it('asks before it clears the history, and deletes each chat with one call', async () => {
    const { onDelete } = setup();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear history' }));
    expect(screen.getByRole('menu', { name: 'Delete all saved chats?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(null);
    await waitFor(() => expect(screen.getByRole('menu', { name: 'Your chats' })).toBeVisible());
  });

  it('keeps the question and says so when the device did not take the delete', async () => {
    const onDelete = vi.fn(() => Promise.resolve(false));
    setup({ onDelete });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete “A bin for pens?”' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The chat history did not change. Try again.'
    );
    expect(screen.getByRole('menu', { name: 'Delete this chat?' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledTimes(2);
  });

  it('sends one delete while the first one runs', () => {
    const onDelete = vi.fn(() => new Promise<boolean>(() => undefined));
    setup({ onDelete });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear history' }));
    const confirm = screen.getByRole('menuitem', { name: 'Delete' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('takes the focus on its first chat, and moves it with the arrow keys', async () => {
    setup();
    await frame();
    const first = screen.getByRole('menuitem', { name: /^A bin for pens/ });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Delete “A bin for pens?”' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? first, { key: 'End' });
    expect(screen.getByRole('menuitem', { name: 'Clear history' })).toHaveFocus();
  });

  it('closes on Escape, gives the focus back to its button, and keeps the key from the page', async () => {
    const onPage = vi.fn();
    document.addEventListener('keydown', onPage);
    const { onClose } = setup();
    await frame();
    fireEvent.keyDown(screen.getByRole('menuitem', { name: /^A bin for pens/ }), { key: 'Escape' });
    document.removeEventListener('keydown', onPage);

    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Title' })).toHaveFocus();
    expect(onPage).not.toHaveBeenCalled();
  });

  it('closes on a press outside, but not on a press on its own button or inside it', () => {
    const { onClose } = setup();
    fireEvent.mouseDown(screen.getByRole('menuitem', { name: 'Clear history' }));
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Title' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('closes when the focus leaves it for another control, and stays while its view changes', async () => {
    const { onClose } = setup();
    await frame();
    const first = screen.getByRole('menuitem', { name: /^A bin for pens/ });
    fireEvent.blur(first, { relatedTarget: null });
    fireEvent.blur(first, {
      relatedTarget: screen.getByRole('menuitem', { name: 'Clear history' }),
    });
    fireEvent.blur(first, { relatedTarget: screen.getByRole('button', { name: 'Title' }) });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.blur(first, { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows each delete on a touch screen, where no pointer hovers', () => {
    const { unmount } = setup();
    const hidden = screen.getByRole('menuitem', { name: 'Delete “A bin for pens?”' });
    expect(hidden).toHaveClass('opacity-0', 'group-hover:opacity-100');
    unmount();
    setup({ touch: true });
    expect(screen.getByRole('menuitem', { name: 'Delete “A bin for pens?”' })).not.toHaveClass(
      'opacity-0'
    );
  });
});
