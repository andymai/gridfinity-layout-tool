import { describe, expect, it, beforeEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { gridUnits } from '@/core/types';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));
import type { DrawerOutline } from '@/core/types';
import { clearProposedBins, showProposedBins } from '@/features/grid-editor/store/proposedBins';
import { DrawerOutlineOverlay } from './DrawerOutlineOverlay';

const U = 42;

const L_SHAPE: DrawerOutline = {
  vertices: [
    { x: 0, y: 0 },
    { x: 6 * U, y: 0 },
    { x: 6 * U, y: 2 * U },
    { x: 4 * U, y: 2 * U },
    { x: 4 * U, y: 4 * U },
    { x: 0, y: 4 * U },
  ],
};

function renderOverlay() {
  return render(<DrawerOutlineOverlay cellSize={40} gap={2} />);
}

describe('DrawerOutlineOverlay', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('renders nothing for rectangular drawers', () => {
    renderOverlay();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('grows the SVG viewport to hold an outline reaching past the grid (#3107)', () => {
    // The perimeter's right edge sits at 7u in a 6-wide drawer. The viewport
    // must widen to it (default 42mm pitch → 42px/unit) rather than clip it.
    const OVERSIZE: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 7 * U, y: 0 },
        { x: 7 * U, y: 2 * U },
        { x: 4 * U, y: 2 * U },
        { x: 4 * U, y: 4 * U },
        { x: 0, y: 4 * U },
      ],
    };
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        drawer: { ...s.layout.drawer, width: gridUnits(6), depth: gridUnits(4), outline: OVERSIZE },
      },
    }));
    renderOverlay();
    const svg = screen.getByRole('img');
    // gap 2, cell 40 → 42px/unit; the 6-unit grid is ~250px but the shape needs 7u.
    expect(Number(svg.getAttribute('width'))).toBeCloseTo(7 * (40 + 2), 0);
  });

  it('hides the current shape while a proposal takes it off or replaces it', () => {
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        drawer: { ...s.layout.drawer, width: gridUnits(6), depth: gridUnits(4), outline: L_SHAPE },
      },
    }));
    renderOverlay();
    const grid = { width: gridUnits(6), depth: gridUnits(4) };
    act(() => showProposedBins({ bins: [], leaving: [], grid, outline: null }));
    expect(screen.queryByRole('img')).toBeNull();
    act(() => showProposedBins({ bins: [], leaving: [], grid }));
    expect(screen.getByRole('img')).toBeInTheDocument();
    act(() => clearProposedBins());
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('renders the hatch and boundary for a shaped drawer', () => {
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        drawer: { ...s.layout.drawer, width: gridUnits(6), depth: gridUnits(4), outline: L_SHAPE },
      },
    }));
    const { container } = renderOverlay();
    expect(screen.getByRole('img')).toBeInTheDocument();
    const paths = container.querySelectorAll('path');
    expect(paths).toHaveLength(2);
    // Even-odd outside fill references the hatch pattern.
    const patternIdAttr = container.querySelector('pattern')?.getAttribute('id');
    expect(paths[0].getAttribute('fill')).toBe(`url(#${patternIdAttr})`);
    expect(paths[0].getAttribute('fill-rule')).toBe('evenodd');
    // The boundary path is stroked, not filled.
    expect(paths[1].getAttribute('fill')).toBe('none');
  });

  it('draws the padding rim and plate boundary when the baseplate has padding', () => {
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        drawer: { ...s.layout.drawer, width: gridUnits(6), depth: gridUnits(4), outline: L_SHAPE },
        baseplateParams: {
          ...s.layout.baseplateParams,
          paddingLeft: 8,
          paddingRight: 8,
          paddingFront: 8,
          paddingBack: 8,
        },
      },
    }));
    const { container } = renderOverlay();
    const paths = container.querySelectorAll('path');
    // hatch + rim + plate boundary + shape boundary.
    expect(paths).toHaveLength(4);
    // The rim is an even-odd ring between plate and shape.
    expect(paths[1].getAttribute('fill-rule')).toBe('evenodd');
    expect(paths[1].getAttribute('class')).toContain('fill-accent');
    // The plate boundary is a dashed accent stroke.
    expect(paths[2].getAttribute('stroke-dasharray')).toBe('4 3');
  });

  it('frames the padding rim of an oversize outline so it is not clipped (#3107)', () => {
    // Right/back-heavy padding pushes the rim past the raw outline's bbox; the
    // viewport must include the rim, not just the shape.
    const OVERSIZE: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 7 * U, y: 0 },
        { x: 7 * U, y: 2 * U },
        { x: 4 * U, y: 2 * U },
        { x: 4 * U, y: 4 * U },
        { x: 0, y: 4 * U },
      ],
    };
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        drawer: { ...s.layout.drawer, width: gridUnits(6), depth: gridUnits(4), outline: OVERSIZE },
        baseplateParams: {
          ...s.layout.baseplateParams,
          paddingLeft: 4,
          paddingRight: 24,
          paddingFront: 4,
          paddingBack: 24,
        },
      },
    }));
    const { container } = renderOverlay();
    const svg = screen.getByRole('img');
    const svgW = Number(svg.getAttribute('width'));
    const svgH = Number(svg.getAttribute('height'));
    // Every drawn vertex (rim, plate boundary, shape) must sit inside the SVG —
    // the outside hatch (path 0) uses H/V commands, so skip it.
    const drawn = [...container.querySelectorAll('path')].slice(1);
    expect(drawn.length).toBeGreaterThan(0);
    for (const path of drawn) {
      const nums = (path.getAttribute('d') ?? '').match(/-?\d+(?:\.\d+)?/g) ?? [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        expect(Number(nums[i])).toBeGreaterThanOrEqual(-0.05);
        expect(Number(nums[i])).toBeLessThanOrEqual(svgW + 0.05);
        expect(Number(nums[i + 1])).toBeGreaterThanOrEqual(-0.05);
        expect(Number(nums[i + 1])).toBeLessThanOrEqual(svgH + 0.05);
      }
    }
  });

  it('omits the rim when padding would fold the shape (dropped by the resolver)', () => {
    // A one-unit-wide top slot; 30+30mm L/R padding crosses its walls.
    const SLOT: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 6 * U, y: 0 },
        { x: 6 * U, y: 4 * U },
        { x: 3.5 * U, y: 4 * U },
        { x: 3.5 * U, y: 1 * U },
        { x: 2.5 * U, y: 1 * U },
        { x: 2.5 * U, y: 4 * U },
        { x: 0, y: 4 * U },
      ],
    };
    useLayoutStore.setState((s) => ({
      layout: {
        ...s.layout,
        drawer: { ...s.layout.drawer, width: gridUnits(6), depth: gridUnits(4), outline: SLOT },
        baseplateParams: {
          ...s.layout.baseplateParams,
          paddingLeft: 30,
          paddingRight: 30,
        },
      },
    }));
    const { container } = renderOverlay();
    // Falls back to hatch + boundary only — no rim/plate boundary.
    expect(container.querySelectorAll('path')).toHaveLength(2);
  });
});
