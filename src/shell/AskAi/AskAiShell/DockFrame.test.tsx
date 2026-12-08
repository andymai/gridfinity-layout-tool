import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DockFrame } from './DockFrame';
import { DOCK_WIDTH, useDockWidth } from './dockWidth';

const handle = (): HTMLElement => screen.getByRole('separator', { name: 'Resize Ask AI' });
const frame = (): HTMLElement => screen.getByTestId('panel').parentElement as HTMLElement;

function show(props: { open?: boolean; width?: number; maxWidth?: number } = {}) {
  return render(
    <DockFrame
      open={props.open ?? true}
      width={props.width ?? 392}
      maxWidth={props.maxWidth ?? 560}
    >
      <div data-testid="panel" />
    </DockFrame>
  );
}

beforeEach(() => {
  localStorage.clear();
  useDockWidth.setState({ width: DOCK_WIDTH.fallback });
  Element.prototype.setPointerCapture = vi.fn();
});

describe('DockFrame', () => {
  it('holds the width while open, and takes no box while closed', () => {
    const { rerender } = show();
    expect(frame()).toHaveStyle({ width: '392px' });
    expect(handle()).toHaveAttribute('aria-valuenow', '392');
    expect(handle()).toHaveAttribute('aria-valuemin', '360');
    expect(handle()).toHaveAttribute('aria-valuemax', '560');
    const panel = screen.getByTestId('panel');
    rerender(
      <DockFrame open={false} width={392} maxWidth={560}>
        <div data-testid="panel" />
      </DockFrame>
    );
    expect(screen.getByTestId('panel')).toBe(panel);
    expect(frame()).toHaveClass('contents');
    expect(frame().style.width).toBe('');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('shows a drag as it moves and saves the width once, on release', () => {
    show();
    fireEvent.pointerDown(handle(), { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 940, pointerId: 1 });
    expect(frame()).toHaveStyle({ width: '452px' });
    expect(useDockWidth.getState().width).toBe(392);
    fireEvent.pointerMove(handle(), { clientX: 900, pointerId: 1 });
    fireEvent.pointerUp(handle(), { clientX: 900, pointerId: 1 });
    expect(useDockWidth.getState().width).toBe(492);
    expect(localStorage.getItem('gridfinity-ask-ai-dock-width')).toBe('492');
  });

  it('keeps its resize keys from the shortcuts of the page, which move a selected bin', () => {
    const page = vi.fn();
    window.addEventListener('keydown', page);
    show();
    for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
      fireEvent.keyDown(handle(), { key });
    }
    expect(page).not.toHaveBeenCalled();
    fireEvent.keyDown(handle(), { key: 'Delete' });
    expect(page).toHaveBeenCalledOnce();
    window.removeEventListener('keydown', page);
  });

  it('keeps a drag inside the least width and the widest that the window allows', () => {
    show({ maxWidth: 424 });
    fireEvent.pointerDown(handle(), { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 400, pointerId: 1 });
    expect(frame()).toHaveStyle({ width: '424px' });
    fireEvent.pointerMove(handle(), { clientX: 1600, pointerId: 1 });
    expect(frame()).toHaveStyle({ width: '360px' });
    fireEvent.pointerCancel(handle(), { pointerId: 1 });
    expect(useDockWidth.getState().width).toBe(360);
  });

  it('keeps the chosen width on a press with no move, and ignores a move with no press', () => {
    useDockWidth.setState({ width: 560 });
    show({ width: 424, maxWidth: 424 });
    fireEvent.pointerMove(handle(), { clientX: 100, pointerId: 1 });
    expect(frame()).toHaveStyle({ width: '424px' });
    fireEvent.pointerDown(handle(), { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerUp(handle(), { clientX: 1000, pointerId: 1 });
    expect(useDockWidth.getState().width).toBe(560);
    fireEvent.pointerDown(handle(), { button: 2, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 900, pointerId: 1 });
    expect(frame()).toHaveStyle({ width: '424px' });
  });

  it('ends a drag one time when the release also ends the capture', () => {
    const setWidth = vi.spyOn(useDockWidth.getState(), 'setWidth');
    show();
    fireEvent.pointerDown(handle(), { button: 0, clientX: 1000, pointerId: 1 });
    fireEvent.pointerMove(handle(), { clientX: 980, pointerId: 1 });
    fireEvent.pointerUp(handle(), { clientX: 980, pointerId: 1 });
    fireEvent.lostPointerCapture(handle(), { pointerId: 1 });
    expect(setWidth).toHaveBeenCalledTimes(1);
    setWidth.mockRestore();
  });

  it('resizes from the keyboard and resets on a double-click', () => {
    show();
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(useDockWidth.getState().width).toBe(408);
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(useDockWidth.getState().width).toBe(376);
    fireEvent.keyDown(handle(), { key: 'End' });
    expect(useDockWidth.getState().width).toBe(560);
    fireEvent.keyDown(handle(), { key: 'Home' });
    expect(useDockWidth.getState().width).toBe(360);
    const other = fireEvent.keyDown(handle(), { key: 'a' });
    expect(other).toBe(true);
    fireEvent.doubleClick(handle());
    expect(useDockWidth.getState().width).toBe(392);
  });
});
