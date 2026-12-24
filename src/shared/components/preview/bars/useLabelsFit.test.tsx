import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BAR_NEIGHBOR, BAR_ROOM, useBarFit, useLabelsFit } from './useLabelsFit';

const LABELED = 300;
const ICONS = 90;
const STEPS = [300, 200, 90];
const size = { room: 0, neighbor: 0 };
let resized: () => void = () => {};
const watched = new Set<Element>();

beforeEach(() => {
  watched.clear();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(fit: () => void) {
        resized = fit;
      }
      observe(el: Element): void {
        watched.add(el);
      }
      disconnect(): void {}
    }
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.room);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.hasAttribute(BAR_NEIGHBOR)) return size.neighbor;
    if (this.dataset.step) return STEPS[Number(this.dataset.step)];
    return this.textContent === 'labels' ? LABELED : ICONS;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Bar({ name = 'en' }: { readonly name?: string }) {
  const [ref, fits] = useLabelsFit(name);
  return (
    <div {...{ [BAR_ROOM]: '' }}>
      <div ref={ref} data-testid="bar">
        {fits ? 'labels' : 'icons'}
      </div>
      <div {...{ [BAR_NEIGHBOR]: '' }} />
    </div>
  );
}
const resize = (room: number, neighbor = 0): void => {
  Object.assign(size, { room, neighbor });
  act(() => resized());
};
const bar = () => screen.getByTestId('bar');

describe('useLabelsFit', () => {
  it('drops the labels in a narrow view and brings them back in a wide one', () => {
    size.room = 400;
    render(<Bar />);
    expect(bar()).toHaveTextContent('labels');
    resize(299);
    expect(bar()).toHaveTextContent('icons');
    resize(300);
    expect(bar()).toHaveTextContent('labels');
  });

  it('leaves room for what is beside the bar', () => {
    size.room = 400;
    render(<Bar />);
    resize(400, 93);
    expect(bar()).toHaveTextContent('icons');
    resize(400, 92);
    expect(bar()).toHaveTextContent('labels');
  });

  it('hears of a change of what is beside the bar, which can leave the view and the bar as they are', () => {
    size.room = 400;
    render(<Bar />);
    expect([...watched].some((el) => el.hasAttribute(BAR_NEIGHBOR))).toBe(true);
  });

  it('measures again in another language', () => {
    size.room = 250;
    const { rerender } = render(<Bar />);
    expect(bar()).toHaveTextContent('icons');
    size.room = 400;
    rerender(<Bar name="de" />);
    expect(bar()).toHaveTextContent('labels');
  });
});

describe('useBarFit', () => {
  function Steps() {
    const [ref, step] = useBarFit('en', 2);
    return (
      <div {...{ [BAR_ROOM]: '' }}>
        <div ref={ref} data-testid="bar" data-step={step} />
      </div>
    );
  }
  const at = () => Number(bar().dataset.step);

  it('goes only as far as it has to, and back again', () => {
    size.room = 150;
    render(<Steps />);
    expect(at()).toBe(2);
    resize(200);
    expect(at()).toBe(1);
    resize(299);
    expect(at()).toBe(1);
    resize(300);
    expect(at()).toBe(0);
    resize(250);
    expect(at()).toBe(1);
  });
});
