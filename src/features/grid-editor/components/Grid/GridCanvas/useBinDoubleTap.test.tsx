import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GridCanvas } from '@/features/grid-editor/components/Grid/GridCanvas';
import { useLayoutStore, useMobileStore, useSelectionStore, useViewStore } from '@/core/store';
import { binId, gridUnits, layerId } from '@/core/types';
import type * as ResponsiveModule from '@/shared/hooks/useResponsive';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';

// Simulate a touch device; the width comes from the window
vi.mock('@/shared/hooks/useResponsive', async (importActual) => {
  const { useResponsive } = await importActual<typeof ResponsiveModule>();
  return { useResponsive: () => ({ ...useResponsive(), isTouchDevice: true }) };
});

const PHONE = 390;
const TABLET = 800;
const LANDSCAPE_TABLET = 1024;

const pens = createTestBin({ id: binId('pens'), width: gridUnits(2), depth: gridUnits(2) });
const tape = createTestBin({
  id: binId('tape'),
  x: gridUnits(3),
  width: gridUnits(2),
  depth: gridUnits(2),
});

/** Every element reports this box, so a point in it is inside each bin. */
const BOX = new DOMRect(0, 0, 100, 100);
const INSIDE = { clientX: 50, clientY: 50 };
const OUTSIDE = { clientX: 120, clientY: 50 };

type Point = typeof INSIDE;

interface TapOptions {
  readonly at?: Point;
  readonly pointerType?: string;
  readonly holdMs?: number;
  /** Where the browser sends the click: to what is under the finger once it lifts. */
  readonly clickOn?: () => Element;
}

const onDesign = vi.fn();
const onStartResize = vi.fn();

function draw(width: number): void {
  vi.stubGlobal('innerWidth', width);
  render(
    <>
      <GridCanvas
        gridRef={createRef<HTMLDivElement>()}
        cellSize={64}
        gap={2}
        onStartDraw={vi.fn()}
        onStartDrag={vi.fn()}
        onStartResize={onStartResize}
        renderSelectedBinAction={(bin) => <button onClick={() => onDesign(bin.id)}>design</button>}
      />
      <div data-testid="backdrop" aria-hidden="true" onClick={hidePanel} />
    </>
  );
}

const binEl = (id: string = pens.id): Element => document.querySelector(`[data-bin-id="${id}"]`)!;
const handleEl = (): Element => screen.getByLabelText('Resize right edge');
const designEl = (): Element => screen.getByText('design');
/** Like the backdrop of the tablet panel: outside the canvas, and a click on it closes the panel. */
const backdropEl = (): Element => screen.getByTestId('backdrop');

const wait = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

/**
 * Sends the events of one tap and returns whether its click came through. A tap
 * always ends in a click: Safari sends it also when the page prevents the touchend.
 */
function tap(target: Element, options: TapOptions = {}): boolean {
  const { at = INSIDE, pointerType = 'touch', holdMs = 0, clickOn = () => target } = options;
  const press = { button: 0, pointerId: 1, pointerType, isPrimary: true, ...at };
  // A resize captures the pointer on the body, which then gets the release.
  const captured = target.closest('.resize-handle') !== null;
  fireEvent.pointerDown(target, press);
  wait(holdMs);
  fireEvent.pointerUp(captured ? document.body : target, press);
  return fireEvent.click(clickOn());
}

const hidePanel = (): void => useViewStore.setState({ rightPanelCollapsed: true });
const panelShows = (): boolean => !useViewStore.getState().rightPanelCollapsed;
const labelBox = (): string | null => useSelectionStore.getState().quickLabelBinId;

describe('useBinDoubleTap', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(BOX);
    resetAllStores();
    useLayoutStore.setState({ layout: createTestLayout({ bins: [pens, tape] }) });
    useSelectionStore.setState({ activeLayerId: layerId('layer1') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('on a phone', () => {
    it('opens the inspector sheet and leaves the right panel alone', () => {
      hidePanel();
      draw(PHONE);
      tap(binEl());
      wait(100);
      tap(binEl());
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
      expect(panelShows()).toBe(false);
    });

    it('keeps an open inspector sheet open', () => {
      useMobileStore.setState({ activeMobilePanel: 'inspector' });
      draw(PHONE);
      tap(binEl());
      wait(100);
      tap(binEl());
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
    });

    it('takes a mouse double-click as before: the sheet and the label box', () => {
      draw(PHONE);
      tap(binEl(), { pointerType: 'mouse' });
      wait(100);
      tap(binEl(), { pointerType: 'mouse' });
      fireEvent.doubleClick(binEl());
      expect(useMobileStore.getState().activeMobilePanel).toBe('inspector');
      expect(labelBox()).toBe(pens.id);
    });
  });

  describe.each([TABLET, LANDSCAPE_TABLET, 1280])('on a touch screen %i px wide', (width) => {
    beforeEach(hidePanel);

    it('shows the hidden right panel and stops the click of the second tap', () => {
      draw(width);
      expect(tap(binEl())).toBe(true);
      wait(100);
      expect(tap(binEl())).toBe(false);
      expect(panelShows()).toBe(true);
      expect(useMobileStore.getState().activeMobilePanel).toBeNull();
      expect(useSelectionStore.getState().selectedBinIds).toEqual([pens.id]);
    });

    it('takes a second tap on the design button that the first tap brought', () => {
      draw(width);
      tap(binEl());
      wait(100);
      expect(tap(designEl())).toBe(false);
      expect(panelShows()).toBe(true);
      expect(onDesign).not.toHaveBeenCalled();
    });

    it('takes a second tap on a resize handle that the first tap brought', () => {
      draw(width);
      tap(binEl());
      wait(100);
      expect(tap(handleEl())).toBe(false);
      expect(panelShows()).toBe(true);
    });
  });

  describe('the click of the tap that opened the inspector', () => {
    beforeEach(hidePanel);

    it.each(['touch', 'pen'])('does not close it on the tablet backdrop (%s)', (pointerType) => {
      draw(TABLET);
      tap(binEl(), { pointerType });
      wait(100);
      tap(binEl(), { pointerType, clickOn: backdropEl });
      fireEvent.doubleClick(backdropEl());
      expect(panelShows()).toBe(true);

      wait(400);
      tap(backdropEl(), { pointerType });
      expect(panelShows()).toBe(false);
    });

    it('comes with a mouse press, which does not focus a field under the finger', () => {
      draw(LANDSCAPE_TABLET);
      tap(binEl());
      wait(100);
      tap(binEl());
      expect(fireEvent.mouseDown(backdropEl())).toBe(false);

      wait(400);
      expect(fireEvent.mouseDown(backdropEl())).toBe(true);
    });
  });

  it('shows the inspector in a panel that is open on its history', () => {
    useViewStore.setState({ rightPanelTab: 'history' });
    draw(LANDSCAPE_TABLET);
    tap(binEl());
    wait(100);
    expect(tap(binEl())).toBe(false);
    expect(useViewStore.getState().rightPanelTab).toBe('inspector');
    expect(panelShows()).toBe(true);
  });

  it('lets the click through when the inspector already shows', () => {
    draw(LANDSCAPE_TABLET);
    tap(binEl());
    wait(100);
    expect(tap(binEl())).toBe(true);
    fireEvent.doubleClick(binEl());
    expect(panelShows()).toBe(true);
    expect(labelBox()).toBe(pens.id);
  });

  it('creates no design with two or three quick taps when the inspector already shows', () => {
    draw(LANDSCAPE_TABLET);
    tap(binEl());
    wait(200);
    tap(designEl());
    wait(200);
    tap(designEl());
    expect(onDesign).not.toHaveBeenCalled();
  });

  describe('the design button', () => {
    beforeEach(hidePanel);

    it('does not take the click of the tap that brought it under the finger', () => {
      draw(LANDSCAPE_TABLET);
      tap(binEl(), { clickOn: designEl });
      expect(useSelectionStore.getState().selectedBinIds).toEqual([pens.id]);
      expect(onDesign).not.toHaveBeenCalled();
    });

    it('takes its own tap once the time for a double-tap is over', () => {
      draw(LANDSCAPE_TABLET);
      tap(binEl(), { clickOn: designEl });
      wait(400);
      tap(designEl());
      expect(onDesign).toHaveBeenCalledExactlyOnceWith(pens.id);
      expect(panelShows()).toBe(false);
    });
  });

  describe('what is not a double-tap', () => {
    beforeEach(hidePanel);

    it('two slow taps', () => {
      draw(TABLET);
      tap(binEl());
      wait(400);
      expect(tap(binEl())).toBe(true);
      expect(panelShows()).toBe(false);
    });

    it('a tap on each of two bins', () => {
      draw(TABLET);
      tap(binEl());
      wait(100);
      tap(binEl(tape.id));
      expect(panelShows()).toBe(false);
    });

    it('a tap and a drag', () => {
      draw(TABLET);
      tap(binEl());
      wait(100);
      const press = { button: 0, pointerId: 1, pointerType: 'touch', isPrimary: true };
      fireEvent.pointerDown(binEl(), { ...press, ...INSIDE });
      fireEvent.pointerUp(binEl(), { ...press, ...OUTSIDE });
      expect(panelShows()).toBe(false);
    });

    it.each([
      { name: 'the bin', pressed: () => binEl() },
      { name: 'a handle', pressed: () => handleEl() },
    ])('a tap and a drag on $name that comes back to its start', ({ pressed }) => {
      draw(TABLET);
      tap(binEl());
      wait(100);
      const press = { button: 0, pointerId: 1, pointerType: 'touch', isPrimary: true };
      fireEvent.pointerDown(pressed(), { ...press, ...INSIDE });
      fireEvent.pointerMove(document.body, { ...press, ...OUTSIDE });
      fireEvent.pointerMove(document.body, { ...press, ...INSIDE });
      fireEvent.pointerUp(document.body, { ...press, ...INSIDE });
      expect(panelShows()).toBe(false);
    });

    it('a tap after a long press, which opens the menu', () => {
      draw(TABLET);
      tap(binEl(), { holdMs: 600 });
      wait(100);
      tap(binEl());
      expect(panelShows()).toBe(false);
    });

    it('two taps on a handle outside the bin, where a neighbour can be', () => {
      useSelectionStore.setState({ selectedBinIds: [pens.id] });
      draw(TABLET);
      tap(handleEl(), { at: OUTSIDE });
      wait(100);
      tap(handleEl(), { at: OUTSIDE });
      expect(panelShows()).toBe(false);
    });
  });

  it('still starts a resize with the second press', () => {
    hidePanel();
    draw(TABLET);
    tap(binEl());
    wait(100);
    fireEvent.pointerDown(handleEl(), { button: 0, pointerId: 1, isPrimary: true, ...INSIDE });
    expect(onStartResize).toHaveBeenCalledWith(pens.id, 'e', 1);
  });

  it('leaves a mouse double-click to the label box', () => {
    hidePanel();
    draw(TABLET);
    tap(binEl(), { pointerType: 'mouse' });
    wait(100);
    expect(tap(binEl(), { pointerType: 'mouse' })).toBe(true);
    fireEvent.doubleClick(binEl());
    expect(panelShows()).toBe(false);
    expect(labelBox()).toBe(pens.id);
  });

  it('opens only the inspector for a pen, and lets the next finger tap click', () => {
    hidePanel();
    draw(TABLET);
    tap(binEl(), { pointerType: 'pen' });
    wait(100);
    tap(binEl(), { pointerType: 'pen' });
    fireEvent.doubleClick(binEl());
    expect(panelShows()).toBe(true);
    expect(labelBox()).toBeNull();

    wait(1000);
    expect(tap(binEl())).toBe(true);
  });
});
