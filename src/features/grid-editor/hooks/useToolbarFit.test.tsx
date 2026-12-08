import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useToolbarFit } from './useToolbarFit';

/** What a browser would lay out: the toolbar's width, and each layout's two groups. */
const layout = {
  toolbar: 800,
  wide: [245, 404],
  narrow: [110, 260],
};

const watchers: { callback: ResizeObserverCallback; live: boolean }[] = [];
const original = window.ResizeObserver;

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
  const narrow = useToolbarFit(ref, contentKey);
  return (
    <div
      ref={ref}
      data-testid="toolbar"
      data-narrow={narrow || undefined}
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
  const toolbar = screen.getByTestId('toolbar');
  Object.defineProperty(toolbar, 'clientWidth', { configurable: true, get: () => layout.toolbar });
  for (const group of Array.from(toolbar.children)) {
    group.getBoundingClientRect = () => {
      const widths = toolbar.hasAttribute('data-narrow') ? layout.narrow : layout.wide;
      return { width: widths[Number((group as HTMLElement).dataset.group)] } as DOMRect;
    };
  }
  settle();
  return { rerender: (key) => view.rerender(<Toolbar contentKey={key} />) };
}

beforeEach(() => {
  watchers.length = 0;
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
});

afterEach(() => {
  window.ResizeObserver = original;
});

describe('useToolbarFit', () => {
  it('is wide while the two groups and the gap between them fit inside the padding', () => {
    layout.toolbar = 245 + 404 + 16 + 32;
    mount();
    expect(isNarrow()).toBe(false);
  });

  it('is narrow when the wide layout needs one pixel more than the toolbar has', () => {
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

  it('measures the wide layout again for a new content key', () => {
    layout.toolbar = 600;
    const view = mount('en:two layers');
    settle();
    expect(isNarrow()).toBe(true);

    layout.wide = [125, 260];
    settle();
    expect(isNarrow()).toBe(true);

    view.rerender('en:one layer');
    expect(isNarrow()).toBe(false);
    settle();
    expect(isNarrow()).toBe(false);

    layout.wide = [245, 404];
    view.rerender('en:two layers');
    settle();
    expect(isNarrow()).toBe(true);
  });

  it('goes narrow again for a new key whose wide layout has the same widths', () => {
    layout.toolbar = 600;
    const view = mount('one');
    settle();
    expect(isNarrow()).toBe(true);

    view.rerender('other');
    expect(isNarrow()).toBe(false);
    settle();
    expect(isNarrow()).toBe(true);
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
