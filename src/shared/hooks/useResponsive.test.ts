import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement, Fragment } from 'react';
import { render, renderHook, act } from '@testing-library/react';
import { useResponsive } from '@/shared/hooks';
import { BREAKPOINTS } from '@/core/constants';

function createMatchMediaMock(matches: Record<string, boolean>) {
  const listeners: Map<string, Set<() => void>> = new Map();

  return (query: string) => ({
    matches: matches[query] ?? false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn((event: string, cb: () => void) => {
      if (!listeners.has(query)) {
        listeners.set(query, new Set());
      }
      listeners.get(query)!.add(cb);
    }),
    removeEventListener: vi.fn((event: string, cb: () => void) => {
      listeners.get(query)?.delete(cb);
    }),
    dispatchEvent: vi.fn(),
    // Helper to trigger change events
    _triggerChange: () => {
      listeners.get(query)?.forEach((cb) => cb());
    },
  });
}

describe('useResponsive', () => {
  const originalInnerWidth = window.innerWidth;
  const originalInnerHeight = window.innerHeight;
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    // Reset window dimensions
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 1024,
    });
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: 768,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: originalInnerWidth,
    });
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: originalInnerHeight,
    });
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    vi.restoreAllMocks();
  });

  describe('breakpoint detection', () => {
    it('detects mobile breakpoint (< 768px)', () => {
      Object.defineProperty(window, 'innerWidth', { value: 600, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: true,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: false,
          '(pointer: coarse)': false,
          '(orientation: landscape)': false,
        }),
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.isMobile).toBe(true);
      expect(result.current.isTablet).toBe(false);
      expect(result.current.isDesktop).toBe(false);
      expect(result.current.layoutMode).toBe('mobile');
    });

    it('detects tablet breakpoint (768-899px)', () => {
      Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: true,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: false,
          '(pointer: coarse)': false,
          '(orientation: landscape)': true,
        }),
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.isMobile).toBe(false);
      expect(result.current.isTablet).toBe(true);
      expect(result.current.isDesktop).toBe(false);
      expect(result.current.layoutMode).toBe('tablet');
    });

    it('detects desktop breakpoint (>= 900px)', () => {
      Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: true,
          '(pointer: coarse)': false,
          '(orientation: landscape)': true,
        }),
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.isMobile).toBe(false);
      expect(result.current.isTablet).toBe(false);
      expect(result.current.isDesktop).toBe(true);
      expect(result.current.layoutMode).toBe('desktop');
    });
  });

  describe('touch detection', () => {
    it('detects touch device via pointer: coarse', () => {
      Object.defineProperty(window, 'innerWidth', { value: 768, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: true,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: false,
          '(pointer: coarse)': true,
          '(orientation: landscape)': false,
        }),
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.isTouchDevice).toBe(true);
    });

    it('detects non-touch device', () => {
      Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: true,
          '(pointer: coarse)': false,
          '(orientation: landscape)': true,
        }),
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.isTouchDevice).toBe(false);
    });
  });

  describe('orientation detection', () => {
    it('detects landscape orientation', () => {
      Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: true,
          '(pointer: coarse)': false,
          '(orientation: landscape)': true,
        }),
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.isLandscape).toBe(true);
    });

    it('detects portrait orientation', () => {
      Object.defineProperty(window, 'innerWidth', { value: 768, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 1024, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: true,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: false,
          '(pointer: coarse)': true,
          '(orientation: landscape)': false,
        }),
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.isLandscape).toBe(false);
    });
  });

  describe('viewport dimensions', () => {
    it('returns viewport width and height', () => {
      Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: true,
          '(pointer: coarse)': false,
          '(orientation: landscape)': true,
        }),
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.viewportWidth).toBe(1280);
      expect(result.current.viewportHeight).toBe(800);
    });
  });

  describe('resize handling', () => {
    it('updates on window resize (debounced)', () => {
      vi.useFakeTimers();

      Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: true,
          '(pointer: coarse)': false,
          '(orientation: landscape)': true,
        }),
      });

      const { result } = renderHook(() => useResponsive());
      expect(result.current.viewportWidth).toBe(1024);

      // Simulate resize
      act(() => {
        Object.defineProperty(window, 'innerWidth', { value: 600, configurable: true });
        Object.defineProperty(window, 'matchMedia', {
          writable: true,
          configurable: true,
          value: createMatchMediaMock({
            [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: true,
            [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
            [`(min-width: ${BREAKPOINTS.LG}px)`]: false,
            '(pointer: coarse)': false,
            '(orientation: landscape)': false,
          }),
        });
        window.dispatchEvent(new Event('resize'));
      });

      // Resize events are debounced by 100ms for INP improvement
      // Advance timers to trigger the debounced update
      act(() => {
        vi.advanceTimersByTime(100);
      });

      expect(result.current.viewportWidth).toBe(600);
      expect(result.current.isMobile).toBe(true);

      vi.useRealTimers();
    });
  });

  describe('cleanup', () => {
    it('removes event listeners on unmount', () => {
      const removeEventListenerSpy = vi.fn();
      const mockMatchMedia = (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: removeEventListenerSpy,
        dispatchEvent: vi.fn(),
      });

      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: mockMatchMedia,
      });

      const { unmount } = renderHook(() => useResponsive());
      unmount();

      // Should have removed listeners for all media queries and resize
      expect(removeEventListenerSpy).toHaveBeenCalled();
    });
  });

  describe('legacy media query lists', () => {
    function legacyMatchMedia(width: number) {
      const listeners = new Set<() => void>();
      const addListener = vi.fn((cb: () => void) => {
        listeners.add(cb);
      });
      const removeListener = vi.fn((cb: () => void) => {
        listeners.delete(cb);
      });
      const matchMedia = (query: string) => ({
        matches:
          query === `(max-width: ${BREAKPOINTS.MD - 1}px)`
            ? width < BREAKPOINTS.MD
            : query === `(min-width: ${BREAKPOINTS.LG}px)`
              ? width >= BREAKPOINTS.LG
              : false,
        addListener,
        removeListener,
      });
      const trigger = () => {
        listeners.forEach((cb) => cb());
      };
      return { matchMedia, addListener, removeListener, trigger };
    }

    it('useResponsive does not throw when matchMedia returns an object without addEventListener', () => {
      Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
      const legacy = legacyMatchMedia(1200);
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: legacy.matchMedia,
      });

      const { result } = renderHook(() => useResponsive());

      expect(result.current.layoutMode).toBe('desktop');
      expect(legacy.addListener).toHaveBeenCalled();

      act(() => {
        Object.defineProperty(window, 'innerWidth', { value: 600, configurable: true });
        legacy.trigger();
      });

      expect(result.current.layoutMode).toBe('mobile');
    });

    it('useResponsive keeps working when matchMedia returns neither addEventListener nor addListener', () => {
      Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: () => ({ matches: false }),
      });

      const { result, unmount } = renderHook(() => useResponsive());

      expect(result.current.layoutMode).toBe('tablet');
      expect(() => unmount()).not.toThrow();
    });

    it('removes legacy listeners with removeListener on unmount', () => {
      Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
      const legacy = legacyMatchMedia(1200);
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: legacy.matchMedia,
      });

      const { unmount } = renderHook(() => useResponsive());
      unmount();

      expect(legacy.removeListener).toHaveBeenCalledTimes(legacy.addListener.mock.calls.length);
      for (const [cb] of legacy.addListener.mock.calls) {
        expect(legacy.removeListener).toHaveBeenCalledWith(cb);
      }
    });
  });

  describe('shared listeners', () => {
    const TOUCH_QUERY = '(pointer: coarse)';

    function setViewport(width: number, height = 768) {
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
    }

    function installMatchMedia(coarse = false) {
      const listeners: { query: string; cb: () => void }[] = [];
      const touch = { coarse };
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: (query: string) => ({
          matches: query === TOUCH_QUERY && touch.coarse,
          media: query,
          addEventListener: (_event: string, cb: () => void) => {
            listeners.push({ query, cb });
          },
          removeEventListener: (_event: string, cb: () => void) => {
            const index = listeners.findIndex((l) => l.query === query && l.cb === cb);
            if (index !== -1) listeners.splice(index, 1);
          },
        }),
      });
      const change = (query: string) => {
        for (const l of listeners.filter((entry) => entry.query === query)) l.cb();
      };
      return { listeners, touch, change };
    }

    function trackResizeListeners() {
      const active: unknown[] = [];
      const add = window.addEventListener.bind(window);
      const remove = window.removeEventListener.bind(window);
      vi.spyOn(window, 'addEventListener').mockImplementation(
        (type: string, cb: EventListenerOrEventListenerObject, options?: unknown) => {
          if (type === 'resize') active.push(cb);
          add(type, cb, options as AddEventListenerOptions);
        }
      );
      vi.spyOn(window, 'removeEventListener').mockImplementation(
        (type: string, cb: EventListenerOrEventListenerObject, options?: unknown) => {
          if (type === 'resize' && active.includes(cb)) active.splice(active.indexOf(cb), 1);
          remove(type, cb, options as EventListenerOptions);
        }
      );
      return active;
    }

    function renderConsumers(count: number) {
      const renders = Array.from({ length: count }, () => 0);
      const seen: ReturnType<typeof useResponsive>[] = [];
      function Consumer({ index }: { index: number }) {
        const state = useResponsive();
        renders[index]++;
        seen[index] = state;
        return null;
      }
      const view = render(
        createElement(
          Fragment,
          null,
          renders.map((_, index) => createElement(Consumer, { key: index, index }))
        )
      );
      return { ...view, renders, seen };
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives 50 consumers one set of listeners and one render each', () => {
      const { listeners } = installMatchMedia();
      const resizeListeners = trackResizeListeners();

      const { renders, unmount } = renderConsumers(50);

      expect(listeners).toHaveLength(5);
      expect(new Set(listeners.map((l) => l.query)).size).toBe(5);
      expect(resizeListeners).toHaveLength(1);
      expect(renders).toEqual(Array.from({ length: 50 }, () => 1));

      unmount();
      expect(listeners).toHaveLength(0);
      expect(resizeListeners).toHaveLength(0);
    });

    it('keeps the listeners until the last consumer unmounts', () => {
      const { listeners } = installMatchMedia();
      const resizeListeners = trackResizeListeners();
      const first = renderHook(() => useResponsive());
      const second = renderHook(() => useResponsive());

      first.unmount();
      expect(listeners).toHaveLength(5);
      expect(resizeListeners).toHaveLength(1);

      setViewport(600);
      act(() => {
        for (const { cb } of [...listeners]) cb();
      });
      expect(second.result.current.layoutMode).toBe('mobile');

      second.unmount();
      expect(listeners).toHaveLength(0);
      expect(resizeListeners).toHaveLength(0);
    });

    it('gives every consumer the same object and renders each once per change', () => {
      vi.useFakeTimers();
      installMatchMedia();
      const { renders, seen } = renderConsumers(3);
      const before = seen[0];

      setViewport(1100);
      act(() => {
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(99);
      });
      expect(renders).toEqual([1, 1, 1]);

      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(renders).toEqual([2, 2, 2]);
      expect(seen[0]).not.toBe(before);
      expect(seen[0].viewportWidth).toBe(1100);
      expect(seen[1]).toBe(seen[0]);
      expect(seen[2]).toBe(seen[0]);
    });

    it('restarts the resize delay on each resize event', () => {
      vi.useFakeTimers();
      installMatchMedia();
      const { renders, seen } = renderConsumers(1);

      for (const width of [1100, 1200]) {
        setViewport(width);
        act(() => {
          window.dispatchEvent(new Event('resize'));
          vi.advanceTimersByTime(60);
        });
      }
      expect(renders).toEqual([1]);

      act(() => {
        vi.advanceTimersByTime(40);
      });
      expect(renders).toEqual([2]);
      expect(seen[0].viewportWidth).toBe(1200);
    });

    it('keeps the object and does not render when no field changed', () => {
      vi.useFakeTimers();
      const { listeners } = installMatchMedia();
      const { renders, seen } = renderConsumers(1);
      const before = seen[0];

      act(() => {
        window.dispatchEvent(new Event('resize'));
        vi.advanceTimersByTime(100);
        for (const { cb } of [...listeners]) cb();
      });

      expect(renders).toEqual([1]);
      expect(seen[0]).toBe(before);
    });

    it('drops a pending resize update when the last consumer unmounts', () => {
      vi.useFakeTimers();
      installMatchMedia();
      const { unmount } = renderHook(() => useResponsive());

      window.dispatchEvent(new Event('resize'));
      expect(vi.getTimerCount()).toBe(1);

      unmount();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('reads the window again after every consumer is gone', () => {
      installMatchMedia();
      const first = renderHook(() => useResponsive());
      expect(first.result.current.layoutMode).toBe('desktop');
      first.unmount();

      setViewport(600);
      const second = renderHook(() => useResponsive());
      expect(second.result.current.layoutMode).toBe('mobile');
      expect(second.result.current.viewportWidth).toBe(600);
    });

    it('sees a change between the first render and the first listener', () => {
      const { touch } = installMatchMedia();
      const { result } = renderHook(() => {
        const state = useResponsive();
        touch.coarse = true;
        return state;
      });

      expect(result.current.isTouchDevice).toBe(true);
    });

    // Two tests on purpose: the second must not see the matchMedia of the first.
    for (const coarse of [false, true]) {
      it(`uses the matchMedia of the current test (coarse pointer: ${coarse})`, () => {
        const { listeners, touch, change } = installMatchMedia(coarse);
        const { result } = renderHook(() => useResponsive());
        expect(result.current.isTouchDevice).toBe(coarse);
        expect(listeners).toHaveLength(5);

        touch.coarse = !coarse;
        act(() => change(TOUCH_QUERY));
        expect(result.current.isTouchDevice).toBe(!coarse);
      });
    }
  });

  describe('breakpoint edge cases', () => {
    it('handles exact mobile boundary (767px)', () => {
      Object.defineProperty(window, 'innerWidth', { value: 767, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: true,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: false,
          '(pointer: coarse)': false,
          '(orientation: landscape)': true,
        }),
      });

      const { result } = renderHook(() => useResponsive());
      expect(result.current.isMobile).toBe(true);
      expect(result.current.layoutMode).toBe('mobile');
    });

    it('handles exact tablet boundary (768px)', () => {
      Object.defineProperty(window, 'innerWidth', { value: 768, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: true,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: false,
          '(pointer: coarse)': false,
          '(orientation: landscape)': false,
        }),
      });

      const { result } = renderHook(() => useResponsive());
      expect(result.current.isTablet).toBe(true);
      expect(result.current.layoutMode).toBe('tablet');
    });

    it('handles exact desktop boundary (900px)', () => {
      Object.defineProperty(window, 'innerWidth', { value: 900, configurable: true });
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: createMatchMediaMock({
          [`(max-width: ${BREAKPOINTS.MD - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.MD}px) and (max-width: ${BREAKPOINTS.LG - 1}px)`]: false,
          [`(min-width: ${BREAKPOINTS.LG}px)`]: true,
          '(pointer: coarse)': false,
          '(orientation: landscape)': true,
        }),
      });

      const { result } = renderHook(() => useResponsive());
      expect(result.current.isDesktop).toBe(true);
      expect(result.current.layoutMode).toBe('desktop');
    });
  });
});
