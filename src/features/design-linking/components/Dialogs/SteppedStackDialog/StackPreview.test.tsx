import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer';
import { StackPreview } from './StackPreview';

const low = (depth: number): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth,
  height: 5,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
  lowFront: { side: 'front', heightMm: 10, angleDeg: 60 },
});

const pointsOf = (polygon: Element): number[][] =>
  (polygon.getAttribute('points') ?? '').split(' ').map((point) => point.split(',').map(Number));

describe('StackPreview', () => {
  it('names the picture by the number of bins', () => {
    render(<StackPreview bins={[low(3), low(2)]} />);
    expect(screen.getByRole('img', { name: /2 bins/ })).toBeInTheDocument();
  });

  it('draws the upper bin higher on the screen and inside the frame', () => {
    render(<StackPreview bins={[low(3), low(2)]} />);
    const svg = screen.getByRole('img');
    const [lower, upper] = [...svg.querySelectorAll('polygon')].map((polygon) =>
      pointsOf(polygon).map(([, y]) => y)
    );
    expect(Math.max(...upper)).toBeLessThan(Math.max(...lower));
    const [, top, , height] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number);
    expect(Math.min(...upper)).toBeGreaterThan(top);
    expect(Math.max(...lower)).toBeLessThan(top + height);
  });
});
