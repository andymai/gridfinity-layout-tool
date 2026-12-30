import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useRef } from 'react';
import { render, screen } from '@testing-library/react';
import { useClampedMenuPosition } from '@/shared/hooks/useClampedMenuPosition';

const MARGIN = 8;

function Harness({ x, y, isOpen = true }: { x: number; y: number; isOpen?: boolean }) {
  const menuRef = useRef<HTMLDivElement>(null);
  useClampedMenuPosition({ isOpen, x, y, menuRef });
  return <div ref={menuRef} data-testid="menu" style={{ left: x, top: y }} />;
}

describe('useClampedMenuPosition', () => {
  let size: { width: number; height: number };

  beforeEach(() => {
    size = { width: 200, height: 300 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => size as DOMRect
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('leaves a menu that fits at its position', () => {
    render(<Harness x={100} y={120} />);
    expect(screen.getByTestId('menu')).toHaveStyle({ left: '100px', top: '120px' });
  });

  it('moves a menu back from the right and bottom edges', () => {
    render(<Harness x={window.innerWidth - 5} y={window.innerHeight - 5} />);
    expect(screen.getByTestId('menu')).toHaveStyle({
      left: `${window.innerWidth - 200 - MARGIN}px`,
      top: `${window.innerHeight - 300 - MARGIN}px`,
    });
  });

  it('keeps the margin at the left and top edges', () => {
    render(<Harness x={2} y={0} />);
    expect(screen.getByTestId('menu')).toHaveStyle({ left: `${MARGIN}px`, top: `${MARGIN}px` });
  });

  it('starts a menu that is larger than the window at the margin', () => {
    size = { width: window.innerWidth + 100, height: window.innerHeight + 100 };
    render(<Harness x={300} y={300} />);
    expect(screen.getByTestId('menu')).toHaveStyle({ left: `${MARGIN}px`, top: `${MARGIN}px` });
  });

  it('clamps again when the position changes', () => {
    const { rerender } = render(<Harness x={100} y={120} />);
    rerender(<Harness x={100} y={window.innerHeight - 5} />);
    expect(screen.getByTestId('menu')).toHaveStyle({
      left: '100px',
      top: `${window.innerHeight - 300 - MARGIN}px`,
    });
  });

  it('clamps again when the menu grows, and stops after unmount', () => {
    let resize = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resize = () => callback([], this);
        }
        observe() {}
        unobserve() {}
        disconnect = disconnect;
      }
    );
    const y = window.innerHeight - 300 - MARGIN;
    const { unmount } = render(<Harness x={100} y={y} />);
    expect(screen.getByTestId('menu')).toHaveStyle({ top: `${y}px` });

    size = { width: 200, height: 400 };
    resize();
    expect(screen.getByTestId('menu')).toHaveStyle({ top: `${y - 100}px` });

    unmount();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('clamps again when the window changes size, and stops after unmount', () => {
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 900);
    const { unmount } = render(<Harness x={1052} y={500} />);
    const menu = screen.getByTestId('menu');
    expect(menu).toHaveStyle({ left: '1052px', top: '500px' });

    vi.stubGlobal('innerWidth', 900);
    vi.stubGlobal('innerHeight', 600);
    window.dispatchEvent(new Event('resize'));
    expect(menu).toHaveStyle({
      left: `${900 - 200 - MARGIN}px`,
      top: `${600 - 300 - MARGIN}px`,
    });

    unmount();
    vi.stubGlobal('innerWidth', 700);
    window.dispatchEvent(new Event('resize'));
    expect(menu.style.left).toBe(`${900 - 200 - MARGIN}px`);
  });

  it('does nothing while the menu is closed', () => {
    render(<Harness x={0} y={0} isOpen={false} />);
    expect(screen.getByTestId('menu')).toHaveStyle({ left: '0px', top: '0px' });
  });
});
