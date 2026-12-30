import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from '@/design-system';
import { useAnchoredMenu } from './useAnchoredMenu';

function Harness({ onClose, onPick }: { onClose?: () => void; onPick?: () => void }) {
  const { isOpen, menuStyle, menuButtonRef, menuRef, toggle, withClose, onMenuKeyDown } =
    useAnchoredMenu({ onClose });
  return (
    <div>
      <button ref={menuButtonRef} onClick={toggle} aria-expanded={isOpen}>
        more
      </button>
      {isOpen && (
        <div ref={menuRef} role="menu" tabIndex={-1} style={menuStyle} onKeyDown={onMenuKeyDown}>
          <button role="menuitem" onClick={withClose(() => onPick?.())}>
            pick
          </button>
        </div>
      )}
      <button onClick={withClose(() => onPick?.())}>direct</button>
      <span data-testid="outside">outside</span>
    </div>
  );
}

function rectAt(top: number): DOMRect {
  return { top, bottom: top + 20, right: 300, left: 260, width: 40, height: 20 } as DOMRect;
}

describe('useAnchoredMenu', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
  });

  it('opens below the button, right-aligned, with a fixed position', () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'more' });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(rectAt(100));

    fireEvent.click(button);

    const menu = screen.getByRole('menu');
    expect(menu.style.position).toBe('fixed');
    expect(menu.style.right).toBe('700px');
    expect(menu.style.top).toBe('124px');
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens above the button when there is little room below', () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'more' });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(rectAt(700));

    fireEvent.click(button);

    const menu = screen.getByRole('menu');
    expect(menu.style.bottom).toBe('104px');
    expect(menu.style.top).toBe('');
  });

  it('clamps max-height to the room below and scrolls, so content taller than the viewport never lands off-screen', () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'more' });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(rectAt(100));

    fireEvent.click(button);

    const menu = screen.getByRole('menu');
    expect(menu.style.maxHeight).toBe('676px');
    expect(menu.style.overflowY).toBe('auto');
  });

  it('clamps max-height to the room above when opening upward', () => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'more' });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(rectAt(700));

    fireEvent.click(button);

    const menu = screen.getByRole('menu');
    expect(menu.style.maxHeight).toBe('696px');
    expect(menu.style.overflowY).toBe('auto');
  });

  it.each([
    ['taller than the room below', 400, 420, { top: '', bottom: '384px' }],
    ['no taller than that', 300, 420, { top: '444px', bottom: '' }],
    ['taller, with even less room above', 700, 200, { top: '224px', bottom: '' }],
  ])('turns up only for the larger room: a menu %s', (_what, items, buttonTop, expected) => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(items);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      return Math.min(items, Number.parseFloat(this.style.maxHeight));
    });
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'more' });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(rectAt(buttonTop));

    fireEvent.click(button);

    const { top, bottom } = screen.getByRole('menu').style;
    expect({ top, bottom }).toEqual(expected);
    vi.restoreAllMocks();
  });

  it('closes on a click outside and reports it', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'more' }));

    fireEvent.mouseDown(screen.getByTestId('outside'));

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('stays open on a mousedown inside the menu', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'more' }));

    fireEvent.mouseDown(screen.getByRole('menuitem'));

    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('runs an item action, then closes and reports it', () => {
    const onClose = vi.fn();
    const onPick = vi.fn();
    render(<Harness onClose={onClose} onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: 'more' }));

    fireEvent.click(screen.getByRole('menuitem'));

    expect(onPick).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it.each([false, true])('closes on Tab and gives the focus back (shift: %s)', (shiftKey) => {
    render(<Harness />);
    const button = screen.getByRole('button', { name: 'more' });
    fireEvent.click(button);
    const item = screen.getByRole('menuitem');
    item.focus();

    expect(fireEvent.keyDown(item, { key: 'Tab', shiftKey })).toBe(false);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('leaves the focus on a button outside the menu that runs an action', async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const direct = screen.getByRole('button', { name: 'direct' });

    await userEvent.click(direct);

    expect(onPick).toHaveBeenCalledOnce();
    expect(direct).toHaveFocus();
  });

  it('toggles closed from the button and reports it', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const button = screen.getByRole('button', { name: 'more' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('gives the focus back to the button after an item and on Escape', async () => {
    const user = userEvent.setup();
    const focusedByPick = vi.fn(() => document.activeElement);
    render(<Harness onPick={focusedByPick} />);
    const button = screen.getByRole('button', { name: 'more' });

    await user.click(button);
    await user.click(screen.getByRole('menuitem'));
    expect(focusedByPick).toHaveReturnedWith(button);
    expect(button).toHaveFocus();

    await user.click(button);
    await waitFor(() => expect(screen.getByRole('menuitem')).toHaveFocus());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('leaves the focus where a click outside puts it', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Harness />
        <input aria-label="field" />
      </>
    );
    await user.click(screen.getByRole('button', { name: 'more' }));
    await user.click(screen.getByRole('textbox'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('opens above the dialog that holds its button', () => {
    render(
      <Dialog.Root open onClose={vi.fn()} aria-label="Library">
        <Harness />
      </Dialog.Root>
    );
    fireEvent.click(screen.getByRole('button', { name: 'more' }));
    expect(Number(screen.getByRole('menu').style.zIndex)).toBeGreaterThan(
      Number(screen.getByRole('dialog').style.zIndex)
    );
  });
});
