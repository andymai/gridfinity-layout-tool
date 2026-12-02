import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { SceneShape, SceneTrace } from '@/shared/scanTrace';
import { ScanOverlay } from './ScanOverlay';

const box = (x0: number, y0: number, x1: number, y1: number): SceneShape => {
  const points = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  return { imagePoints: points, outputPoints: points };
};

const IMAGE = { width: 100, height: 80, data: new Uint8ClampedArray(100 * 80 * 4) };
const ring: SceneShape = { ...box(10, 10, 50, 50), holes: [box(20, 20, 40, 40)] };
const scene = (shapes: SceneShape[]): SceneTrace => ({
  shapes,
  units: 'px',
  card: null,
  grid: null,
  reference: null,
});

describe('ScanOverlay', () => {
  it('draws a kept hole as part of its tool', () => {
    const { container } = render(
      <ScanOverlay image={IMAGE} scene={scene([ring])} shapes={[ring]} keepHoles />
    );
    const d = container.querySelector('path')?.getAttribute('d') ?? '';
    expect(d.match(/M/g)).toHaveLength(2);
  });

  it('outlines the sheet of paper only when handed one', () => {
    const sheet = box(2, 2, 98, 78).imagePoints;
    const { container, rerender } = render(
      <ScanOverlay image={IMAGE} scene={scene([ring])} shapes={[ring]} keepHoles sheet={sheet} />
    );
    expect(container.querySelector('polygon')?.getAttribute('points')).toBe('2,2 98,2 98,78 2,78');
    expect(container.querySelector('text')).toHaveTextContent('Paper');
    rerender(<ScanOverlay image={IMAGE} scene={scene([ring])} shapes={[ring]} keepHoles />);
    expect(container.querySelector('polygon')).toBeNull();
    expect(container.querySelector('text')).toBeNull();
  });

  it('names the card over its outline, centred above its top edge', () => {
    const [a, b, c, d] = box(60, 30, 90, 50).imagePoints;
    const withCard = { ...scene([ring]), card: { corners: [a, b, c, d] as const, fitness: 1 } };
    const { container } = render(
      <ScanOverlay image={IMAGE} scene={withCard} shapes={[ring]} keepHoles badgeRadius={4} />
    );
    const label = container.querySelector('text');
    expect(label).toHaveTextContent('Card');
    expect(label?.getAttribute('x')).toBe('75');
    expect(Number(label?.getAttribute('y'))).toBeLessThan(30);
  });

  it('keeps the name inside the photo for a card at its top corner', () => {
    const [a, b, c, d] = box(80, 0, 100, 12).imagePoints;
    const withCard = { ...scene([ring]), card: { corners: [a, b, c, d] as const, fitness: 1 } };
    const { container } = render(
      <ScanOverlay image={IMAGE} scene={withCard} shapes={[ring]} keepHoles badgeRadius={4} />
    );
    const pill = container.querySelector('rect');
    const x = Number(pill?.getAttribute('x'));
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + Number(pill?.getAttribute('width'))).toBeLessThanOrEqual(IMAGE.width);
    expect(Number(pill?.getAttribute('y'))).toBeGreaterThanOrEqual(0);
  });

  it('names a sheet the caller draws itself, and nothing while a new reference is marked', () => {
    const corners = box(2, 2, 98, 78).imagePoints;
    const [a, b, c, d] = corners;
    const onPaper: SceneTrace = {
      ...scene([ring]),
      reference: { kind: 'paper', paper: { corners: [a, b, c, d], widthMm: 297, heightMm: 210 } },
    };
    const { container, rerender } = render(
      <ScanOverlay image={IMAGE} scene={onPaper} shapes={[ring]} keepHoles />
    );
    expect(container.querySelector('polygon')).toBeNull();
    expect(container.querySelector('text')).toHaveTextContent('Paper');
    rerender(
      <ScanOverlay image={IMAGE} scene={onPaper} shapes={[ring]} keepHoles labelled={false} />
    );
    expect(container.querySelector('text')).toBeNull();
  });

  it('draws the outline alone while holes are off', () => {
    const { container } = render(
      <ScanOverlay image={IMAGE} scene={scene([ring])} shapes={[ring]} keepHoles={false} />
    );
    expect(container.querySelector('path')?.getAttribute('d')?.match(/M/g)).toHaveLength(1);
  });

  it('numbers the tools only when there are several', () => {
    const one = render(
      <ScanOverlay image={IMAGE} scene={scene([ring])} shapes={[ring]} keepHoles={false} />
    );
    expect(one.container.querySelectorAll('text')).toHaveLength(0);
    const other = box(60, 10, 90, 30);
    const two = render(
      <ScanOverlay
        image={IMAGE}
        scene={scene([ring, other])}
        shapes={[ring, other]}
        keepHoles={false}
      />
    );
    expect(two.container.querySelectorAll('text')).toHaveLength(2);
  });

  it('sizes the number badges as asked', () => {
    const other = box(60, 10, 90, 30);
    const props = { image: IMAGE, scene: scene([ring, other]), shapes: [ring, other] };
    const fixed = render(<ScanOverlay {...props} keepHoles={false} badgeRadius={3} />);
    expect(fixed.container.querySelector('circle')?.getAttribute('r')).toBe('3');
    const shared = render(<ScanOverlay {...props} keepHoles={false} />);
    expect(shared.container.querySelector('circle')?.getAttribute('r')).toBe('2.5');
  });
});

describe('ScanOverlay between sides', () => {
  const device = [box(10, 10, 30, 30)];
  const served = [box(12, 12, 32, 32), box(60, 10, 80, 30)];
  const draw = (shapes: SceneShape[], side: string) => (
    <ScanOverlay
      image={IMAGE}
      scene={scene(shapes)}
      shapes={shapes}
      keepHoles={false}
      side={side}
    />
  );

  afterEach(() => {
    vi.useRealTimers();
    delete document.documentElement.dataset.reduceMotion;
  });

  it('moves the outlines to the other side, then draws that side', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const view = render(draw(device, 'device'));
    view.rerender(draw(served, 'server'));
    const moving = () => [...view.container.querySelectorAll('path[opacity]')];

    expect(moving()).toHaveLength(2);
    // The tool only the server found grows in from nothing.
    expect(moving().map((path) => path.getAttribute('opacity'))).toEqual(['1', '0']);
    expect(view.container.querySelectorAll('circle')).toHaveLength(0);

    act(() => vi.advanceTimersByTime(400));
    expect(moving()).toHaveLength(0);
    expect(view.container.querySelectorAll('path')).toHaveLength(2);
    expect(view.container.querySelectorAll('circle')).toHaveLength(2);
  });

  it('draws an edit on the same side at once', () => {
    const view = render(draw(served, 'server'));
    view.rerender(draw(served.slice(0, 1), 'server'));
    expect(view.container.querySelectorAll('path[opacity]')).toHaveLength(0);
    expect(view.container.querySelectorAll('path')).toHaveLength(1);
  });

  it("moves nothing under the app's Reduce motion", () => {
    document.documentElement.dataset.reduceMotion = 'true';
    const view = render(draw(device, 'device'));
    view.rerender(draw(served, 'server'));
    expect(view.container.querySelectorAll('path[opacity]')).toHaveLength(0);
    expect(view.container.querySelectorAll('path')).toHaveLength(2);
  });

  it('draws the pointed tool stronger, with its size under it once the scan has a scale', () => {
    const tools = [box(10, 10, 50, 50), box(60, 20, 90, 30)];
    const sized = { ...scene(tools), units: 'mm' as const };
    const { container, rerender } = render(
      <ScanOverlay image={IMAGE} scene={sized} shapes={tools} keepHoles pointed={1} />
    );
    const widths = [...container.querySelectorAll('path')].map((p) =>
      p.getAttribute('stroke-width')
    );
    expect(widths).toEqual(['3', '5']);
    const size = [...container.querySelectorAll('text')].find((t) => t.textContent?.includes('×'));
    expect(size).toHaveTextContent('30 × 10 mm');
    expect(Number(size?.getAttribute('y'))).toBeGreaterThan(30);

    rerender(
      <ScanOverlay image={IMAGE} scene={scene(tools)} shapes={tools} keepHoles pointed={1} />
    );
    expect(container.textContent).not.toContain('×');
  });
});
