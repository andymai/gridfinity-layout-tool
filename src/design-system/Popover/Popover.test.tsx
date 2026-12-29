import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { Popover } from './Popover';
import { createRef } from 'react';

describe('Popover', () => {
  let anchorRef: React.RefObject<HTMLButtonElement | null>;
  let anchorEl: HTMLButtonElement;

  beforeEach(() => {
    anchorEl = document.createElement('button');
    anchorEl.textContent = 'Anchor';
    document.body.appendChild(anchorEl);
    anchorEl.getBoundingClientRect = vi.fn(() => ({
      top: 100,
      left: 50,
      bottom: 140,
      right: 150,
      width: 100,
      height: 40,
      x: 50,
      y: 100,
      toJSON: () => ({}),
    }));

    anchorRef = createRef<HTMLButtonElement>();
    Object.defineProperty(anchorRef, 'current', { value: anchorEl, writable: true });
  });

  afterEach(() => {
    anchorEl.remove();
  });

  it('renders children when open', () => {
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={vi.fn()}>
        <span>Popover content</span>
      </Popover>
    );

    expect(screen.getByText('Popover content')).toBeInTheDocument();
  });

  it('lines up with the end of its anchor while it still scales in', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80);
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={vi.fn()} placement="bottom-end">
        <span>Popover content</span>
      </Popover>
    );
    expect(screen.getByRole('dialog')).toHaveStyle({ left: '70px' });
    vi.restoreAllMocks();
  });

  it('does not render when closed', () => {
    render(
      <Popover anchorRef={anchorRef} isOpen={false} onClose={vi.fn()}>
        <span>Popover content</span>
      </Popover>
    );

    expect(screen.queryByText('Popover content')).not.toBeInTheDocument();
  });

  it('renders in a portal (in document.body)', () => {
    const { container } = render(
      <Popover anchorRef={anchorRef} isOpen onClose={vi.fn()}>
        <span>Portal content</span>
      </Popover>
    );

    // Content should NOT be inside the render container (it's in a portal)
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('closes on Escape key', () => {
    const onClose = vi.fn();
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={onClose}>
        <span>Content</span>
      </Popover>
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('marks an Escape it closes on as handled, so a dialog round it stays open', () => {
    const onClose = vi.fn();
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={onClose}>
        <p>Content</p>
      </Popover>
    );
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(onClose).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
  });

  it('stacks above a modal dialog that holds its anchor', () => {
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    modal.style.zIndex = '51';
    document.body.appendChild(modal);
    modal.appendChild(anchorEl);
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={vi.fn()} aria-label="Menu">
        <p>Content</p>
      </Popover>
    );
    expect(screen.getByRole('dialog', { name: 'Menu' })).toHaveStyle({ zIndex: '52' });
    modal.remove();
  });

  it('closes on click outside', () => {
    const onClose = vi.fn();
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={onClose}>
        <span>Content</span>
      </Popover>
    );

    fireEvent.mouseDown(document.body);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when clicking inside popover', () => {
    const onClose = vi.fn();
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={onClose}>
        <button>Inside</button>
      </Popover>
    );

    fireEvent.mouseDown(screen.getByText('Inside'));

    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close when clicking anchor element', () => {
    const onClose = vi.fn();
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={onClose}>
        <span>Content</span>
      </Popover>
    );

    fireEvent.mouseDown(anchorEl);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('applies custom className', () => {
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={vi.fn()} className="w-64 p-4">
        <span>Content</span>
      </Popover>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('w-64');
    expect(dialog.className).toContain('p-4');
  });

  it('lets a caller class replace the base class it conflicts with', () => {
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={vi.fn()} className="rounded-lg shadow-md">
        <span>Content</span>
      </Popover>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('rounded-lg', 'shadow-md', 'bg-surface-elevated');
    expect(dialog).not.toHaveClass('rounded-xl');
    expect(dialog).not.toHaveClass('shadow-xl');
  });

  it('names the dialog so callers need not nest one of their own', () => {
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={vi.fn()} aria-label="Plate icons">
        <span>Content</span>
      </Popover>
    );

    expect(screen.getByRole('dialog', { name: 'Plate icons' })).toBeInTheDocument();
  });

  it('stays above its anchor when its content grows', () => {
    let grown: () => void = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          grown = callback;
        }
        observe(): void {}
        disconnect(): void {}
      }
    );
    anchorEl.getBoundingClientRect = vi.fn(() => new DOMRect(50, 500, 100, 40));
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100);
    render(
      <Popover anchorRef={anchorRef} isOpen onClose={vi.fn()} placement="top-start">
        <span>Popover content</span>
      </Popover>
    );
    expect(screen.getByRole('dialog').style.top).toBe('394px');
    height.mockReturnValue(180);
    act(() => grown());
    expect(screen.getByRole('dialog').style.top).toBe('314px');
    height.mockRestore();
    vi.unstubAllGlobals();
  });
});
