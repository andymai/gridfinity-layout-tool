import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act, fireEvent, cleanup } from '@testing-library/react';
import { createElement } from 'react';
import { useCanvasPan, type CanvasPanApi } from './useCanvasPan';

function mount(zoom = 2) {
  const setCameraCenter = vi.fn();
  let api: CanvasPanApi | null = null;
  function Harness() {
    api = useCanvasPan(setCameraCenter, zoom);
    return createElement('div');
  }
  render(createElement(Harness));
  const current = (): CanvasPanApi => {
    if (!api) throw new Error('hook not mounted');
    return api;
  };
  return {
    setCameraCenter,
    get api() {
      return current();
    },
    pointerDown(button: number, clientX = 0, clientY = 0): boolean {
      let handled = false;
      act(() => {
        handled = current().onPointerDown({
          button,
          clientX,
          clientY,
          preventDefault: () => undefined,
        });
      });
      return handled;
    },
    move(clientX: number, clientY: number, buttons = 4) {
      act(() => {
        window.dispatchEvent(new PointerEvent('pointermove', { clientX, clientY, buttons }));
      });
    },
    up() {
      act(() => {
        window.dispatchEvent(new PointerEvent('pointerup', {}));
      });
    },
  };
}

const applyLastUpdate = (
  setCameraCenter: ReturnType<typeof vi.fn>,
  prev: { x: number; y: number }
): { x: number; y: number } => {
  const updater = setCameraCenter.mock.calls.at(-1)?.[0] as (p: { x: number; y: number }) => {
    x: number;
    y: number;
  };
  return updater(prev);
};

describe('useCanvasPan', () => {
  beforeEach(() => {
    cleanup();
  });

  it('middle-button drag pans the camera by screen-delta over zoom, Y inverted', () => {
    const h = mount(2);
    expect(h.pointerDown(1, 100, 100)).toBe(true);
    expect(h.api.isPanning).toBe(true);
    h.move(110, 80);

    // dx +10px, dy -20px at zoom 2 → camera x -5mm, y +(-(-20))/2 = -10 … sign:
    // camera moves opposite the drag in x, with y up: x -= dx/z, y += dy/z.
    expect(applyLastUpdate(h.setCameraCenter, { x: 50, y: 50 })).toEqual({ x: 45, y: 40 });

    h.up();
    expect(h.api.isPanning).toBe(false);
  });

  it('ends the pan on a move with no button down', () => {
    const h = mount(1);
    h.pointerDown(1, 100, 100);
    h.move(140, 60, 0);

    expect(h.api.isPanning).toBe(false);
    expect(h.setCameraCenter).not.toHaveBeenCalled();
  });

  it('left-button pans only while Space is held', () => {
    const h = mount(1);
    expect(h.pointerDown(0)).toBe(false);

    fireEvent.keyDown(window, { code: 'Space' });
    expect(h.api.spaceHeld).toBe(true);
    expect(h.pointerDown(0, 10, 10)).toBe(true);
    h.up();

    fireEvent.keyUp(window, { code: 'Space' });
    expect(h.api.spaceHeld).toBe(false);
    expect(h.pointerDown(0)).toBe(false);
  });

  it('ignores Space typed into an editable element', () => {
    const h = mount(1);
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { code: 'Space' });

    expect(h.api.spaceHeld).toBe(false);
    input.remove();
  });

  it('leaves Space to a focused switch so it can toggle', () => {
    const h = mount(1);
    const toggle = document.createElement('button');
    toggle.setAttribute('role', 'switch');
    document.body.appendChild(toggle);
    const event = new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true });
    act(() => {
      toggle.dispatchEvent(event);
    });

    expect(h.api.spaceHeld).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    toggle.remove();
  });

  it.each(['button', 'select'] as const)(
    'leaves Space to a %s that the keyboard focused',
    (tagName) => {
      const h = mount(1);
      const control = document.createElement(tagName);
      document.body.appendChild(control);
      control.focus();
      let native = false;
      act(() => {
        native = fireEvent.keyDown(control, { code: 'Space' });
      });

      expect(native).toBe(true);
      expect(h.api.spaceHeld).toBe(false);
      control.remove();
    }
  );

  it('leaves Space to a button that had the focus before the canvas opened', () => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();
    const h = mount(1);

    expect(fireEvent.keyDown(button, { code: 'Space' })).toBe(true);
    expect(h.api.spaceHeld).toBe(false);
    button.remove();
  });

  it('pans with Space after a click on the button that the keyboard focused', () => {
    const h = mount(1);
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();
    fireEvent.pointerDown(button);

    expect(fireEvent.keyDown(button, { code: 'Space' })).toBe(false);
    expect(h.api.spaceHeld).toBe(true);
    button.remove();
  });

  it.each(['button', 'radio'])(
    'pans with Space while a clicked button (role %s) still has the focus',
    (role) => {
      const h = mount(1);
      const button = document.createElement('button');
      button.setAttribute('role', role);
      // A browser does not mark a button that the pointer focused.
      vi.spyOn(button, 'matches').mockReturnValue(false);
      document.body.appendChild(button);
      button.focus();

      expect(fireEvent.keyDown(button, { code: 'Space' })).toBe(false);
      expect(h.api.spaceHeld).toBe(true);
      button.remove();
    }
  );

  it('leaves Space to an option that the keyboard focused, so it can pick it', () => {
    const h = mount(1);
    const option = document.createElement('button');
    option.setAttribute('role', 'radio');
    document.body.appendChild(option);
    option.focus();

    expect(fireEvent.keyDown(option, { code: 'Space' })).toBe(true);
    expect(h.api.spaceHeld).toBe(false);
    option.remove();
  });

  it('window blur releases a held Space (missed keyup safety)', () => {
    const h = mount(1);
    fireEvent.keyDown(window, { code: 'Space' });
    expect(h.api.spaceHeld).toBe(true);

    fireEvent.blur(window);

    expect(h.api.spaceHeld).toBe(false);
  });
});
