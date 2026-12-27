import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import { Bin } from '@/features/grid-editor/components/Grid/Bin';
import { useMobileStore, useViewStore, useSelectionStore } from '@/core/store';
import { useLayoutStore } from '@/core/store/layout';
import type * as ResponsiveModule from '@/shared/hooks/useResponsive';
import { resetAllStores } from '@/test/testUtils';
import { binId, gridUnits, heightUnits } from '@/core/types';
import type { Bin as BinType, Category, Drawer, Layer } from '@/core/types';

// Simulate a touch device; the width comes from the window
vi.mock('@/shared/hooks/useResponsive', async (importActual) => {
  const { useResponsive } = await importActual<typeof ResponsiveModule>();
  return { useResponsive: () => ({ ...useResponsive(), isTouchDevice: true }) };
});

// Mock navigator.vibrate
const vibrateMock = vi.fn();
Object.defineProperty(navigator, 'vibrate', {
  value: vibrateMock,
  writable: true,
});

const testDrawer: Drawer = { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) };

describe('Mobile Touch Interactions', () => {
  let testBin: BinType;
  let testCategory: Category;
  let testLayer: Layer;
  const mockStartDrag = vi.fn();
  const mockStartResize = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('innerWidth', 375);
    vibrateMock.mockClear();
    mockStartDrag.mockClear();
    mockStartResize.mockClear();

    resetAllStores();
    const { layout } = useLayoutStore.getState();

    testCategory = layout.categories[0];
    testLayer = layout.layers[0];
    testBin = {
      id: binId('test-bin-1'),
      x: gridUnits(2),
      y: gridUnits(2),
      width: gridUnits(2),
      depth: gridUnits(2),
      height: heightUnits(3),
      layerId: testLayer.id,
      category: testCategory.id,
      label: 'Test Bin',
      notes: '',
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('Long-press context menu', () => {
    it('shows context menu after 500ms long press', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');
      expect(binEl).not.toBeNull();

      // Start touch (pointer down)
      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Advance timer to just before threshold
      act(() => {
        vi.advanceTimersByTime(400);
      });

      // Context menu should not be shown yet
      expect(useViewStore.getState().contextMenu).toBeNull();

      // Advance past threshold
      act(() => {
        vi.advanceTimersByTime(150);
      });

      // Context menu should now be shown
      const contextMenu = useViewStore.getState().contextMenu;
      expect(contextMenu).not.toBeNull();
      expect(contextMenu?.binIds).toEqual([testBin.id]);
    });

    it('triggers haptic feedback on long press', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');

      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Advance past long-press threshold
      act(() => {
        vi.advanceTimersByTime(550);
      });

      // Haptic feedback should have been triggered
      expect(vibrateMock).toHaveBeenCalledWith(50);
    });

    it('cancels long press on pointer move > 10px', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');

      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Move pointer more than 10px
      act(() => {
        fireEvent.pointerMove(binEl!, {
          clientX: 115,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Advance past long-press threshold
      act(() => {
        vi.advanceTimersByTime(550);
      });

      // Context menu should not appear (long press was cancelled)
      expect(useViewStore.getState().contextMenu).toBeNull();

      // Drag should have started instead
      expect(mockStartDrag).toHaveBeenCalledWith(testBin.id, 115, 100, expect.any(Number));
    });

    it('cancels long press on pointer up', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');

      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Release before threshold
      act(() => {
        vi.advanceTimersByTime(300);
        fireEvent.pointerUp(binEl!, { pointerId: 1 });
      });

      // Advance past threshold
      act(() => {
        vi.advanceTimersByTime(300);
      });

      // Context menu should not appear
      expect(useViewStore.getState().contextMenu).toBeNull();
    });
  });

  describe('Touch selection', () => {
    it('selects bin on pointer down (touch device)', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');

      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Bin should be selected immediately on touch
      expect(useSelectionStore.getState().selectedBinIds).toContain(testBin.id);
    });

    it('does not start drag immediately on touch (waits for move)', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');

      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Drag should not start until move
      expect(mockStartDrag).not.toHaveBeenCalled();
    });
  });

  describe('Double-tap', () => {
    /** Returns whether the browser may still send this tap's click. */
    function tap(binEl: Element): boolean {
      const at = {
        button: 0,
        clientX: 100,
        clientY: 100,
        pointerId: 1,
        pointerType: 'touch',
        isPrimary: true,
      };
      fireEvent.pointerDown(binEl, at);
      fireEvent.pointerUp(binEl, at);
      return fireEvent.touchEnd(binEl);
    }

    function doubleTapAt(width: number, betweenTapsMs = 100): { clicks: boolean[] } {
      vi.stubGlobal('innerWidth', width);
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );
      const binEl = container.querySelector('[data-bin-id]')!;
      const first = tap(binEl);
      act(() => {
        vi.advanceTimersByTime(betweenTapsMs);
      });
      const second = tap(binEl);
      expect(useSelectionStore.getState().selectedBinIds).toEqual([testBin.id]);
      return { clicks: [first, second] };
    }

    it('opens the inspector sheet on a phone', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      doubleTapAt(390);
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
      expect(useViewStore.getState().rightPanelCollapsed).toBe(true);
    });

    it('keeps an open inspector sheet open on a phone', () => {
      useMobileStore.setState({ activeMobilePanel: 'inspector' });
      doubleTapAt(390);
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
    });

    it.each([800, 1280])('shows the hidden right panel at %i px', (width) => {
      useViewStore.setState({ rightPanelCollapsed: true });
      doubleTapAt(width);
      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
      expect(useMobileStore.getState().activeMobilePanel).toBeNull();
    });

    it('keeps an open right panel open', () => {
      doubleTapAt(1280);
      expect(useViewStore.getState().rightPanelCollapsed).toBe(false);
      expect(useMobileStore.getState().activeMobilePanel).toBeNull();
    });

    it('takes two slow taps as a selection only', () => {
      useViewStore.setState({ rightPanelCollapsed: true });
      expect(doubleTapAt(800, 400).clicks).toEqual([true, true]);
      expect(useViewStore.getState().rightPanelCollapsed).toBe(true);
    });

    it.each([390, 800, 1280])('stops the click of the opening tap at %i px', (width) => {
      useViewStore.setState({ rightPanelCollapsed: true });
      expect(doubleTapAt(width).clicks).toEqual([true, false]);
    });

    it('lets the click through when the inspector already shows', () => {
      expect(doubleTapAt(1280).clicks).toEqual([true, true]);
    });
  });

  describe('Touch drag', () => {
    it('starts drag after moving 10px on touch device', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');

      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Move less than 10px - should not start drag
      act(() => {
        fireEvent.pointerMove(binEl!, {
          clientX: 105,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      expect(mockStartDrag).not.toHaveBeenCalled();

      // Move more than 10px total - should start drag
      act(() => {
        fireEvent.pointerMove(binEl!, {
          clientX: 115,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      expect(mockStartDrag).toHaveBeenCalledWith(testBin.id, 115, 100, expect.any(Number));
    });

    it('does not start drag after long press triggers', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');

      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Wait for long press to trigger
      act(() => {
        vi.advanceTimersByTime(550);
      });

      // Context menu should be showing
      expect(useViewStore.getState().contextMenu).not.toBeNull();

      // Now move - should NOT start drag because long press already triggered
      act(() => {
        fireEvent.pointerMove(binEl!, {
          clientX: 115,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Drag should not have started
      expect(mockStartDrag).not.toHaveBeenCalled();
    });
  });

  describe('Resize handles', () => {
    it('resize handles have 44px touch targets', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={true}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      // Find resize handles by their aria-label
      const rightHandle = container.querySelector('[aria-label="Resize right edge"]');
      const bottomHandle = container.querySelector('[aria-label="Resize bottom edge"]');
      const cornerHandle = container.querySelector('[aria-label="Resize bottom-right corner"]');

      expect(rightHandle).not.toBeNull();
      expect(bottomHandle).not.toBeNull();
      expect(cornerHandle).not.toBeNull();

      // Check touch target sizes (44px minimum per Apple HIG)
      // These should be set to 44px in the component
      expect(rightHandle).toHaveStyle({ width: '44px' });
      expect(cornerHandle).toHaveStyle({ width: '44px', height: '44px' });
    });

    it('starts resize on handle pointer down', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={false}
          isSelected={true}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const cornerHandle = container.querySelector('[aria-label="Resize bottom-right corner"]');

      act(() => {
        fireEvent.pointerDown(cornerHandle!, {
          button: 0,
          clientX: 200,
          clientY: 200,
          pointerId: 1,
          isPrimary: true,
        });
      });

      expect(mockStartResize).toHaveBeenCalledWith(testBin.id, 'se', expect.any(Number));
    });
  });

  describe('Ghost bins', () => {
    it('does not respond to touch events on ghost bins', () => {
      const { container } = render(
        <Bin
          bin={testBin}
          category={testCategory}
          drawer={testDrawer}
          cellSize={32}
          isGhost={true}
          isSelected={false}
          onStartDrag={mockStartDrag}
          onStartResize={mockStartResize}
        />
      );

      const binEl = container.querySelector('[data-bin-id]');

      act(() => {
        fireEvent.pointerDown(binEl!, {
          button: 0,
          clientX: 100,
          clientY: 100,
          pointerId: 1,
          isPrimary: true,
        });
      });

      // Should not select or start drag on ghost bin
      expect(useSelectionStore.getState().selectedBinIds).not.toContain(testBin.id);
      expect(mockStartDrag).not.toHaveBeenCalled();
    });
  });
});
