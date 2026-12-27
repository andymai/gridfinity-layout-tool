import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { BinOverlayGroup } from './BinOverlayGroup';
import type { BinRenderData } from '@/shared/hooks/useExplodedLayerView';
import type { Bin } from '@/core/types';

// Mock SplitLineOverlay to avoid R3F Canvas context requirement
vi.mock('./SplitLineOverlay', () => ({
  SplitLineOverlay: () => <div data-testid="split-line-overlay" />,
}));

function createBinRenderData(overrides: Partial<BinRenderData> = {}): BinRenderData {
  return {
    bin: {
      id: 'bin-1',
      x: 0,
      y: 0,
      width: 2,
      depth: 2,
      height: 3,
      layerId: 'layer-1',
      category: 'cat-1',
      clearanceHeight: 0,
    } as Bin,
    x: 0,
    y: 0,
    z: 0,
    height: 0.5,
    clearanceHeight: 0,
    color: '#ff0000',
    opacity: 1,
    ...overrides,
  };
}

describe('BinOverlayGroup', () => {
  it('renders without crashing', () => {
    const binData = createBinRenderData();
    const { container } = render(
      <BinOverlayGroup binData={binData} maxGridUnits={{ width: 6, depth: 6 }} />
    );
    expect(container).toBeTruthy();
  });

  it('renders with clearance height', () => {
    const binData = createBinRenderData({ clearanceHeight: 1.5 });
    const { container } = render(
      <BinOverlayGroup binData={binData} maxGridUnits={{ width: 6, depth: 6 }} />
    );
    expect(container).toBeTruthy();
  });

  it('stands the clearance zone on the rim of a bin with an overhang', () => {
    const binData = createBinRenderData({
      clearanceHeight: 1.5,
      overhang: {
        bodyZ: 0,
        reaches: [{ z: 0.5, left: 0.5, right: 0, front: 0, back: 0.25 }],
      },
    });
    const { container } = render(
      <BinOverlayGroup binData={binData} maxGridUnits={{ width: 6, depth: 6 }} />
    );
    expect(container.querySelector('mesh')?.getAttribute('position')).toBe('0.75,1.125,1.25');
    expect(container.querySelector('boxGeometry, boxgeometry')?.getAttribute('args')).toBe(
      '2.45,2.2,1.5'
    );
  });

  it('renders with oversized bin needing split lines', () => {
    const binData = createBinRenderData({
      bin: {
        id: 'bin-1',
        x: 0,
        y: 0,
        width: 10,
        depth: 10,
        height: 3,
        layerId: 'layer-1',
        category: 'cat-1',
        clearanceHeight: 0,
      } as Bin,
    });
    const { container } = render(
      <BinOverlayGroup binData={binData} maxGridUnits={{ width: 6, depth: 6 }} />
    );
    expect(container).toBeTruthy();
  });
});
