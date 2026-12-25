import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@testing-library/react';
import { resetAllStores } from '@/test/testUtils';
import { BinOverhangExtension } from './BinOverhangExtension';
import { useLayoutStore } from '@/core/store';
import { createDefaultLayout } from '@/core/constants';
import { createTestBin } from '@/test/testUtils';
import { designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, Drawer, StoredBaseplateParams } from '@/core/types';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import type { CustomBinRef } from '@/features/bin-designer/store/customBinRegistry';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));

const DRAWER: Drawer = { width: gridUnits(5), depth: gridUnits(4), height: heightUnits(6) };

function setup(padding: Partial<StoredBaseplateParams> = {}) {
  const layout = createDefaultLayout();
  useLayoutStore.setState({
    layout: {
      ...layout,
      gridUnitMm: mm(42),
      baseplateParams: {
        magnetHoles: false,
        magnetDiameter: mm(6),
        magnetDepth: mm(2),
        paddingLeft: mm(0),
        paddingRight: mm(0),
        paddingFront: mm(0),
        paddingBack: mm(0),
        ...padding,
      },
    },
  });
}

function bin(overrides: Partial<Bin> = {}): Bin {
  return createTestBin({
    x: gridUnits(0),
    y: gridUnits(0),
    width: gridUnits(1),
    depth: gridUnits(1),
    ...overrides,
  });
}

function renderExt(b: Bin, extra: { showSocketEdge?: boolean; cellSizeY?: number } = {}) {
  // cellSize 32 + gap 2 = 34 px/unit; 21mm = half a unit = 17px.
  return render(
    <BinOverhangExtension
      bin={b}
      drawer={DRAWER}
      cellSize={32}
      cellSizeY={extra.cellSizeY ?? 32}
      gap={2}
      color="#abc"
      socketEdgeColor="#123"
      showSocketEdge={extra.showSocketEdge}
    />
  );
}

function registerDesign(id: string, kind: CustomBinRef['kind']): void {
  upsertRegistryEntry({
    id: designId(id),
    name: id,
    width: 1,
    depth: 1,
    height: 3,
    kind,
    updatedAt: '2026-10-07T00:00:00.000Z',
  });
}

describe('BinOverhangExtension', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    resetCustomBinsCache();
    setup({ paddingLeft: mm(21) });
  });

  describe('drawer margin', () => {
    it('renders nothing when the bin has not opted in', () => {
      const { container } = renderExt(bin({ extendToMargin: false }));
      expect(container.firstChild).toBeNull();
    });

    it('renders nothing for an interior bin', () => {
      const { container } = renderExt(
        bin({ x: gridUnits(1), y: gridUnits(1), extendToMargin: true })
      );
      expect(container.firstChild).toBeNull();
    });

    it.each(['importedMesh', 'assembly'] as const)(
      'renders nothing for an opted-in bin linked to an %s design',
      (kind) => {
        registerDesign('d1', kind);
        const { container } = renderExt(
          bin({ extendToMargin: true, linkedDesignId: designId('d1') })
        );
        expect(container.firstChild).toBeNull();
      }
    );

    it('extends a bin linked to a parametric design', () => {
      registerDesign('d1', 'bin');
      const { container } = renderExt(
        bin({ extendToMargin: true, linkedDesignId: designId('d1') })
      );
      expect((container.firstChild as HTMLElement).style.left).toBe('-17px');
    });

    it('extends into the padded side, scaled to the grid pitch', () => {
      const { container } = renderExt(bin({ extendToMargin: true }));
      const ext = container.firstChild as HTMLElement;
      expect(ext.style.left).toBe('-17px'); // 21/42 * 34
      expect(ext.style.right).toBe('0px');
      expect(ext.style.top).toBe('0px');
      expect(ext.style.backgroundColor).toBe('rgb(170, 187, 204)'); // #abc
    });
  });

  describe('explicit per-placement overhang', () => {
    // The case the drawer-margin path structurally cannot serve: an interior
    // bin, on a drawer with no padding at all, extending on both sides.
    it('extends an interior bin with no baseplate padding', () => {
      setup();
      const { container } = renderExt(
        bin({
          x: gridUnits(2),
          y: gridUnits(1),
          overhang: { enabled: true, left: 7, right: 7, front: 0, back: 0 },
        })
      );
      const ext = container.firstChild as HTMLElement;
      expect(parseFloat(ext.style.left)).toBeCloseTo(-(7 / 42) * 34, 4);
      expect(parseFloat(ext.style.right)).toBeCloseTo(-(7 / 42) * 34, 4);
      expect(ext.style.bottom).toBe('0px');
    });

    it('wins over the drawer margin on the same bin', () => {
      const { container } = renderExt(
        bin({ extendToMargin: true, overhang: { left: 0, right: 21, front: 0, back: 0 } })
      );
      const ext = container.firstChild as HTMLElement;
      // Margin would have extended LEFT by 17px; the explicit overhang replaces it.
      expect(ext.style.left).toBe('0px');
      expect(ext.style.right).toBe('-17px');
    });

    it('ignores an explicitly disabled overhang', () => {
      setup();
      const { container } = renderExt(
        bin({ overhang: { enabled: false, left: 7, right: 7, front: 0, back: 0 } })
      );
      expect(container.firstChild).toBeNull();
    });

    it('ignores an all-zero overhang', () => {
      setup();
      const { container } = renderExt(
        bin({ overhang: { enabled: true, left: 0, right: 0, front: 0, back: 0 } })
      );
      expect(container.firstChild).toBeNull();
    });
  });

  describe('socket edge', () => {
    it('is hidden at rest so the bin reads as its true footprint', () => {
      const { container } = renderExt(bin({ extendToMargin: true }));
      expect(container.querySelectorAll('div')).toHaveLength(1);
    });

    it('outlines the grid footprint when selected or hovered', () => {
      const { container } = renderExt(bin({ extendToMargin: true }), { showSocketEdge: true });
      const divs = container.querySelectorAll('div');
      expect(divs).toHaveLength(2);
      expect((divs[1] as HTMLElement).style.border).toBe('1px dashed rgb(17, 34, 51)');
    });
  });
});

describe('BinOverhangExtension — non-square grid', () => {
  beforeEach(() => {
    resetAllStores();
  });

  // The depth axis has its own pitch and its own row height; converting it with
  // the width's numbers renders a depth overhang at the wrong extent.
  it('scales the depth axis by the Y pitch and row height', () => {
    const layout = createDefaultLayout();
    useLayoutStore.setState({
      layout: { ...layout, gridUnitMm: mm(42), gridUnitMmY: mm(21) },
    });
    const { container } = renderExt(
      bin({ overhang: { enabled: true, left: 21, right: 0, front: 0, back: 21 } }),
      { cellSizeY: 16 }
    );
    const ext = container.firstChild as HTMLElement;
    // Width: 21mm of a 42mm pitch over a 34px unit = half a unit.
    expect(parseFloat(ext.style.left)).toBeCloseTo(-(21 / 42) * 34, 4);
    // Depth: 21mm of a 21mm pitch over an 18px row = a whole unit, not half.
    expect(parseFloat(ext.style.top)).toBeCloseTo(-(21 / 21) * 18, 4);
  });
});

describe('BinOverhangExtension — custom shape', () => {
  it('clips the extension to the grown outline, so the empty cells stay empty', () => {
    resetAllStores();
    setup();
    const { container, getByTestId } = renderExt(
      bin({
        cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
        overhang: { enabled: true, left: 0, right: 42, front: 0, back: 0 },
      }),
      { showSocketEdge: true }
    );
    const clip = container.querySelector('clipPath');
    // The box is twice as wide as the bin, so the notch corner sits at a quarter of it.
    expect(clip?.querySelector('path')?.getAttribute('d')).toContain('0.25 0.5');
    expect(getByTestId('bin-overhang-extension').style.clipPath).toContain(clip?.id);
    expect(container.querySelector('[style*="dashed"]')).toBeNull();
  });
});
