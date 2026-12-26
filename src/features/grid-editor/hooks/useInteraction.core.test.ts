import { createElement } from 'react';
import type { ReactNode } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useInteraction } from '@/features/grid-editor/hooks/useInteraction';
import { useLayoutStore } from '@/core/store/layout';
import { useInteractionStore } from '@/core/store/interaction';
import { gridUnits, heightUnits } from '@/core/types';
import { PresenceContext } from '@/shared/contexts';
import type { CollabPresenceActions } from '@/shared/contexts';
import { getBinId } from '@/test/testUtils';
import { createMockGridRef, setupStores } from './useInteraction.testUtils';
import { layoutCommands } from '@/test/layoutCommands';

describe('cancel', () => {
  beforeEach(() => {
    setupStores();
  });

  it('clears interaction state', () => {
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    // Set up an interaction
    act(() => {
      result.current.startDraw({ x: gridUnits(0), y: gridUnits(0) });
    });

    expect(useInteractionStore.getState().interaction).not.toBeNull();

    // Cancel it
    act(() => {
      result.current.cancel();
    });

    expect(useInteractionStore.getState().interaction).toBeNull();
  });
});

describe('interaction in the store', () => {
  beforeEach(() => {
    setupStores();
  });

  it('holds the interaction that a start handler begins', () => {
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    expect(useInteractionStore.getState().interaction).toBeNull();

    act(() => {
      result.current.startDraw({ x: gridUnits(1), y: gridUnits(2) });
    });

    expect(useInteractionStore.getState().interaction).not.toBeNull();
    expect(useInteractionStore.getState().interaction?.type).toBe('draw');
  });
});

describe('what an interaction update costs', () => {
  const drawTo = (x: number) =>
    act(() => {
      useInteractionStore.getState().setInteraction({
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(x), y: gridUnits(0) },
      });
    });

  beforeEach(() => {
    setupStores();
  });

  it('renders the hook when an interaction starts and ends, and not in between', () => {
    const gridRef = createMockGridRef();
    let renders = 0;
    renderHook(() => {
      renders++;
      return useInteraction(gridRef);
    });

    drawTo(0);
    const afterStart = renders;
    for (let x = 1; x <= 5; x++) drawTo(x);
    expect(renders).toBe(afterStart);

    act(() => useInteractionStore.getState().setInteraction(null));
    expect(renders).toBe(afterStart + 1);
  });

  it('sends each change to collaborators, from the first idle state to the last', () => {
    const updateInteraction = vi.fn();
    const presence: CollabPresenceActions = {
      updateCursor: vi.fn(),
      updateInteraction,
      updateSelection: vi.fn(),
      clearPresence: vi.fn(),
    };
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(PresenceContext, { value: presence }, children);
    const gridRef = createMockGridRef();
    const { unmount } = renderHook(() => useInteraction(gridRef), { wrapper });

    drawTo(1);
    drawTo(2);
    act(() => useInteractionStore.getState().setDropTarget('staging'));
    act(() => useInteractionStore.getState().setInteraction(null));

    const start = { x: 0, y: 0 };
    expect(updateInteraction.mock.calls).toEqual([
      [{ type: 'idle' }],
      [{ type: 'drawing', start, current: { x: 1, y: 0 } }],
      [{ type: 'drawing', start, current: { x: 2, y: 0 } }],
      [{ type: 'idle' }],
    ]);

    unmount();
    drawTo(3);
    expect(updateInteraction).toHaveBeenCalledTimes(4);
  });
});

describe('pointer cancel clears interaction', () => {
  beforeEach(() => {
    setupStores();
  });

  it('pointer cancel clears interaction', () => {
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    act(() => {
      result.current.startDraw({ x: gridUnits(0), y: gridUnits(0) });
    });

    expect(useInteractionStore.getState().interaction).not.toBeNull();

    // Simulate pointer cancel
    act(() => {
      const cancelEvent = new PointerEvent('pointercancel', { bubbles: true });
      document.dispatchEvent(cancelEvent);
    });

    // Interaction should be cleared
    expect(useInteractionStore.getState().interaction).toBeNull();
  });
});

describe('cleanup on unmount', () => {
  beforeEach(() => {
    setupStores();
  });

  it('cleans up event listeners on unmount', () => {
    const gridRef = createMockGridRef();
    const { result, unmount } = renderHook(() => useInteraction(gridRef));

    // Start an interaction
    act(() => {
      result.current.startDraw({ x: gridUnits(0), y: gridUnits(0) });
    });

    expect(useInteractionStore.getState().interaction).not.toBeNull();

    // Unmount should clean up without errors
    expect(() => unmount()).not.toThrow();
  });

  it('cleans up while resize interaction is active', () => {
    const { layout } = useLayoutStore.getState();
    const { addBin } = layoutCommands;
    const layerId = layout.layers[0].id;
    const categoryId = layout.categories[0].id;

    const binId = getBinId(
      addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      })
    );

    const gridRef = createMockGridRef();
    const { result, unmount } = renderHook(() => useInteraction(gridRef));

    // Start resize
    act(() => {
      result.current.startResize(binId, 'e');
    });

    // Unmount while resize is active
    expect(() => unmount()).not.toThrow();
  });

  it('cleans up while drag interaction is active', () => {
    const { layout } = useLayoutStore.getState();
    const { addBin } = layoutCommands;
    const layerId = layout.layers[0].id;
    const categoryId = layout.categories[0].id;

    const binId = getBinId(
      addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      })
    );

    const gridRef = createMockGridRef();
    const { result, unmount } = renderHook(() => useInteraction(gridRef));

    // Start drag
    act(() => {
      result.current.startDrag(binId, 50, 50);
    });

    // Unmount while drag is active
    expect(() => unmount()).not.toThrow();
  });
});
