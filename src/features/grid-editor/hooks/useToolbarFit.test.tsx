import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useToolbarFit } from './useToolbarFit';
import type { ToolbarFit } from './useToolbarFit';

/** What a browser would lay out: the toolbar's width, and each layout's two groups. */
const layout = {
  toolbar: 800,
  wide: [245, 404],
  narrow: [110, 260],
};

const watchers: { callback: ResizeObserverCallback; live: boolean }[] = [];
const original = window.ResizeObserver;
const renders: ToolbarFit[] = [];

/** One pass of the browser: each live observer measures what is in the DOM. */
function settle(): void {
  act(() => {
    for (const watcher of watchers) {
      if (watcher.live) watcher.callback([], {} as ResizeObserver);
    }
  });
}

function Toolbar({ contentKey }: { contentKey: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const fit = useToolbarFit(ref, contentKey);
  renders.push(fit);
  return (
    <div
      ref={ref}
      data-testid="toolbar"
      data-narrow={fit === 'narrow' || undefined}
      style={{ paddingLeft: 16, paddingRight: 16 }}
    >
      <div data-group="0" />
      <div data-group="1" />
    </div>
  );
}

const isNarrow = (): boolean => screen.getByTestId('toolbar').hasAttribute('data-narrow');

function mount(contentKey = 'en'): { rerender: (key: string) => void } {
  const view = render(<Toolbar contentKey={contentKey} />);
  return { rerender: (key) => view.rerender(<Toolbar contentKey={key} />) };
}

beforeEach(() => {
  watchers.length = 0;
  renders.length = 0;
  layout.toolbar = 800;
  layout.wide = [245, 404];
  layout.narrow = [110, 260];
  class WatchedResizeObserver {
    private readonly watcher: { callback: ResizeObserverCallback; live: boolean };
    constructor(callback: ResizeObserverCallback) {
      this.watcher = { callback, live: true };
      watchers.push(this.watcher);
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {
      this.watcher.live = false;
    }
  }
  window.ResizeObserver = WatchedResizeObserver;
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return (this as HTMLElement).dataset.testid === 'toolbar' ? layout.toolbar : 0;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const widths = this.parentElement?.hasAttribute('data-narrow') ? layout.narrow : layout.wide;
    return { width: widths[Number((this as HTMLElement).dataset.group)] ?? 0 } as DOMRect;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.ResizeObserver = original;
});

describe('useToolbarFit', () => {
  it('is wide while the two groups and the gap between them fit inside the padding', () => {
    layout.toolbar = 245 + 404 + 16 + 32;
    mount();
    expect(isNarrow()).toBe(false);
  });

  it('is narrow from its first measure, with no pass of the observer, when the wide layout needs one pixel more', () => {
    layout.toolbar = 245 + 404 + 16 + 32 - 1;
    mount();
    expect(isNarrow()).toBe(true);
  });

  it('stays narrow until the toolbar has the room that the wide layout needed', () => {
    layout.toolbar = 600;
    mount();
    settle();
    expect(isNarrow()).toBe(true);

    layout.toolbar = 690;
    settle();
    expect(isNarrow()).toBe(true);

    layout.toolbar = 700;
    settle();
    expect(isNarrow()).toBe(false);
  });

  it('goes narrow when the wide content grows and the toolbar stays the same', () => {
    layout.toolbar = 720;
    mount();
    expect(isNarrow()).toBe(false);

    layout.wide = [330, 404];
    settle();
    expect(isNarrow()).toBe(true);
  });

  it('keeps the measure of the wide layout while the toolbar is narrow and its key stays', () => {
    layout.toolbar = 600;
    mount();
    expect(isNarrow()).toBe(true);

    layout.wide = [125, 260];
    settle();
    expect(isNarrow()).toBe(true);
  });

  it('measures the wide layout again for a new content key, with no pass of the observer', () => {
    layout.toolbar = 600;
    const view = mount('move mode');
    expect(isNarrow()).toBe(true);

    layout.wide = [125, 260];
    view.rerender('no mode');
    expect(isNarrow()).toBe(false);

    layout.wide = [245, 404];
    view.rerender('move mode');
    expect(isNarrow()).toBe(true);
  });

  it('renders the wide layout for the measure of a new key, then goes narrow again', () => {
    layout.toolbar = 600;
    const view = mount('one');
    expect(isNarrow()).toBe(true);

    renders.length = 0;
    view.rerender('other');
    expect(renders).toEqual(['remeasure', 'narrow']);
    expect(isNarrow()).toBe(true);
  });

  it('names the measure of a new key apart only for a toolbar that was narrow', () => {
    const view = mount('one');
    expect(isNarrow()).toBe(false);

    renders.length = 0;
    view.rerender('other');
    expect(renders).toEqual(['wide', 'wide']);

    layout.wide = [445, 404];
    renders.length = 0;
    view.rerender('long');
    expect(renders).toEqual(['wide', 'narrow']);

    layout.wide = [245, 404];
    renders.length = 0;
    view.rerender('short');
    expect(renders).toEqual(['remeasure', 'wide']);
  });

  it('is wide for a toolbar with no width, such as a hidden one', () => {
    layout.toolbar = 0;
    mount();
    expect(isNarrow()).toBe(false);
  });

  it('stops its observer when the toolbar unmounts', () => {
    const view = render(<Toolbar contentKey="en" />);
    view.unmount();
    expect(watchers.every((watcher) => !watcher.live)).toBe(true);
  });
});
