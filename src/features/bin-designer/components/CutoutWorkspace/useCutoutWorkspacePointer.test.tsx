import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, renderHook } from '@testing-library/react';
import type { InteractionMode } from '../panel/CutoutsSection/cutoutInteractionTypes';
import { useCutoutWorkspacePointer } from './useCutoutWorkspacePointer';

function renderPointer(
  setCameraCenter = vi.fn(),
  deselectAll = vi.fn(),
  handlePointerMove = vi.fn(),
  mode: InteractionMode = { type: 'idle' },
  onRender = vi.fn()
) {
  return renderHook(() => {
    onRender();
    return useCutoutWorkspacePointer({
      mode,
      setMode: vi.fn(),
      cutouts: [],
      selectCutout: vi.fn(),
      deselectAll,
      handlePointerMove,
      handlePointerUp: vi.fn(),
      handlePathBackgroundDown: vi.fn(),
      handleVertexBackgroundDown: vi.fn(),
      zoom: 2,
      setCameraCenter,
      fitToView: vi.fn(),
    });
  });
}

const MIDDLE_BUTTON = 1;
const MIDDLE_HELD = 4;

function pointer(init: PointerEventInit): PointerEvent {
  return new PointerEvent('pointermove', init);
}

describe('useCutoutWorkspacePointer middle-drag pan', () => {
  it('pans the camera while the middle button is held', () => {
    const setCameraCenter = vi.fn();
    const deselectAll = vi.fn();
    const { result } = renderPointer(setCameraCenter, deselectAll);
    act(() => {
      result.current.handleBackgroundPointerDown(
        0,
        0,
        pointer({ button: MIDDLE_BUTTON, buttons: MIDDLE_HELD, clientX: 100, clientY: 100 })
      );
    });
    act(() => {
      window.dispatchEvent(pointer({ buttons: MIDDLE_HELD, clientX: 110, clientY: 90 }));
    });
    expect(deselectAll).not.toHaveBeenCalled();
    expect(result.current.marquee).toBeNull();
    expect(setCameraCenter).toHaveBeenCalledOnce();
    const update = setCameraCenter.mock.calls[0][0] as (p: { x: number; y: number }) => {
      x: number;
      y: number;
    };
    expect(update({ x: 0, y: 0 })).toEqual({ x: -5, y: -5 });
  });

  it('hands no move on to the tool in use while it pans', () => {
    const handlePointerMove = vi.fn();
    const measuring = { type: 'measuring' as const, startX: 0, startY: 0, sticky: true };
    const { result } = renderPointer(vi.fn(), vi.fn(), handlePointerMove, measuring);
    act(() => {
      result.current.handleBackgroundPointerDown(
        0,
        0,
        pointer({ button: MIDDLE_BUTTON, buttons: MIDDLE_HELD, clientX: 100, clientY: 100 })
      );
    });
    act(() => {
      result.current.handleCanvasPointerMove(5, 5, pointer({ buttons: MIDDLE_HELD }));
    });
    expect(handlePointerMove).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new PointerEvent('pointerup'));
    });
    act(() => {
      result.current.handleCanvasPointerMove(6, 6, pointer({}));
    });
    expect(handlePointerMove).toHaveBeenCalledOnce();
  });
});

describe('useCutoutWorkspacePointer cursor position', () => {
  it('tells its readers each new position and never renders its owner for one', () => {
    const onRender = vi.fn();
    const { result } = renderPointer(vi.fn(), vi.fn(), vi.fn(), { type: 'idle' }, onRender);
    const { cursor, handleCanvasPointerMove } = result.current;
    const seen: unknown[] = [];
    cursor.subscribe(() => seen.push(cursor.getState()));
    expect(cursor.getState()).toBeNull();
    onRender.mockClear();

    act(() => handleCanvasPointerMove(1, 2, pointer({})));
    act(() => handleCanvasPointerMove(3, 4, pointer({})));

    expect(seen).toEqual([
      { x: 1, y: 2 },
      { x: 3, y: 4 },
    ]);
    expect(onRender).not.toHaveBeenCalled();
  });

  it('follows the pointer while a tool or a pan has it', () => {
    const measuring = { type: 'measuring' as const, startX: 0, startY: 0, sticky: true };
    const { result } = renderPointer(vi.fn(), vi.fn(), vi.fn(), measuring);
    act(() => result.current.handleCanvasPointerMove(5, 6, pointer({ buttons: 1 })));
    expect(result.current.cursor.getState()).toEqual({ x: 5, y: 6 });

    act(() => {
      result.current.handleBackgroundPointerDown(
        0,
        0,
        pointer({ button: MIDDLE_BUTTON, buttons: MIDDLE_HELD })
      );
    });
    act(() => result.current.handleCanvasPointerMove(7, 8, pointer({ buttons: MIDDLE_HELD })));
    expect(result.current.cursor.getState()).toEqual({ x: 7, y: 8 });
  });
});

describe('useCutoutWorkspacePointer Space-to-pan', () => {
  it('holds Space for panning from the canvas', () => {
    const { result } = renderPointer();
    act(() => {
      fireEvent.keyDown(document.body, { code: 'Space', key: ' ' });
    });
    expect(result.current.spaceHeld).toBe(true);
  });

  it('lets go of Space when the window loses focus before the key comes up', () => {
    const { result } = renderPointer();
    fireEvent.keyDown(document.body, { code: 'Space', key: ' ' });
    fireEvent.blur(window);
    expect(result.current.spaceHeld).toBe(false);
  });

  it('leaves Space to a focused switch, so it still flips', () => {
    const { result } = renderPointer();
    const toggle = document.createElement('button');
    toggle.setAttribute('role', 'switch');
    document.body.appendChild(toggle);
    let allowed = true;
    act(() => {
      allowed = fireEvent.keyDown(toggle, { code: 'Space', key: ' ' });
    });
    expect(allowed).toBe(true);
    expect(result.current.spaceHeld).toBe(false);
    toggle.remove();
  });
});

describe('useCutoutWorkspacePointer drag moves', () => {
  const dragging = {
    type: 'dragging' as const,
    startX: 0,
    startY: 0,
    anchorId: 'a',
    offsets: new Map([['a', { dx: 0, dy: 0 }]]),
  };

  it.each([
    ['Ctrl', { ctrlKey: true }, true],
    ['Cmd', { metaKey: true }, true],
    ['no modifier', {}, false],
  ])('passes %s through as a move that skips snapping', (_name, keys, noSnap) => {
    const handlePointerMove = vi.fn();
    const { result } = renderHook(() =>
      useCutoutWorkspacePointer({
        mode: dragging,
        setMode: vi.fn(),
        cutouts: [],
        selectCutout: vi.fn(),
        deselectAll: vi.fn(),
        handlePointerMove,
        handlePointerUp: vi.fn(),
        handlePathBackgroundDown: vi.fn(),
        handleVertexBackgroundDown: vi.fn(),
        zoom: 2,
        setCameraCenter: vi.fn(),
        fitToView: vi.fn(),
      })
    );
    act(() => {
      result.current.handleCanvasPointerMove(4, 5, pointer({ buttons: 1, ...keys }));
    });
    expect(handlePointerMove).toHaveBeenCalledWith(4, 5, false, false, noSnap);
  });
});
