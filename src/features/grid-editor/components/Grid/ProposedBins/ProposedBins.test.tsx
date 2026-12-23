import { beforeEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { useLayoutStore, useSelectionStore } from '@/core/store';
import { binId, gridUnits, layerId } from '@/core/types';
import { clearProposedBins, showProposedBins } from '@/features/grid-editor/store/proposedBins';
import type { ProposedBin } from '@/features/grid-editor/store/proposedBins';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { calculateBinLayout } from '../Bin/calculateBinLayout';
import { ProposedBins, ProposedGrid } from './ProposedBins';

const ghost = (over: Partial<ProposedBin> = {}): ProposedBin => ({
  id: 'new',
  layerId: 'layer1',
  x: gridUnits(2),
  y: gridUnits(1),
  width: gridUnits(2),
  depth: gridUnits(1),
  label: 'M3',
  color: '#3b82f6',
  ...over,
});

const pliers = createTestBin({ id: binId('pliers'), x: gridUnits(0), y: gridUnits(0) });
const upper = createTestBin({ id: binId('upper'), layerId: layerId('layer2'), x: gridUnits(3) });

const draw = (): HTMLElement => render(<ProposedBins cellSize={40} gap={1} />).container;
const ghosts = (root: HTMLElement): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>('[data-proposed-bin]'),
];
const veils = (root: HTMLElement): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>('[data-proposed-leaving]'),
];

beforeEach(() => {
  resetAllStores();
  clearProposedBins();
  useLayoutStore.setState({ layout: createTestLayout({ bins: [pliers, upper] }) });
  useSelectionStore.setState({ activeLayerId: layerId('layer1') });
});

describe('ProposedBins', () => {
  it('draws nothing with no proposal', () => {
    expect(draw().childElementCount).toBe(0);
  });

  it('draws a ghost at the grid place that a bin of that footprint takes', () => {
    showProposedBins({ bins: [ghost()], leaving: [] });
    const [mark] = ghosts(draw());
    const { drawer } = useLayoutStore.getState().layout;
    const bin = calculateBinLayout({
      binX: gridUnits(2),
      binY: gridUnits(1),
      binWidth: gridUnits(2),
      binDepth: gridUnits(1),
      drawerWidth: drawer.width,
      drawerDepth: drawer.depth,
      cellSize: 40,
      gap: 1,
    });
    expect(mark.style.gridColumn).toBe(`${bin.gridCol} / span ${bin.gridColSpan}`);
    expect(mark.style.gridRow).toBe(`${bin.gridRowStart} / span ${bin.gridRowSpan}`);
    expect(mark).toHaveTextContent('M3');
  });

  it('names a ghost with no label by its size', () => {
    showProposedBins({ bins: [ghost({ label: '' })], leaving: [] });
    expect(ghosts(draw())[0]).toHaveTextContent('2×1');
  });

  it('sizes a half-unit ghost in pixels', () => {
    showProposedBins({ bins: [ghost({ x: gridUnits(0.5), width: gridUnits(1.5) })], leaving: [] });
    const [mark] = ghosts(draw());
    expect(mark.style.width).toBe('60.5px');
    expect(mark.style.marginLeft).toBe('20.5px');
  });

  it('draws only the ghosts of the layer that is open', () => {
    showProposedBins({
      bins: [
        ghost(),
        ghost({ id: 'top', layerId: 'layer2' }),
        ghost({ id: 'added', layerId: 'L9' }),
      ],
      leaving: [],
    });
    expect(ghosts(draw()).map((mark) => mark.dataset.proposedBin)).toEqual(['new']);
    useSelectionStore.setState({ activeLayerId: layerId('layer2') });
    expect(ghosts(draw()).map((mark) => mark.dataset.proposedBin)).toEqual(['top']);
  });

  it('veils a bin that leaves its place, on its own layer only', () => {
    showProposedBins({ bins: [], leaving: [pliers.id, upper.id] });
    const [veil, ...rest] = veils(draw());
    expect(rest).toEqual([]);
    expect(veil.dataset.proposedLeaving).toBe('pliers');
    const { drawer } = useLayoutStore.getState().layout;
    const bin = calculateBinLayout({
      binX: pliers.x,
      binY: pliers.y,
      binWidth: pliers.width,
      binDepth: pliers.depth,
      drawerWidth: drawer.width,
      drawerDepth: drawer.depth,
      cellSize: 40,
      gap: 1,
    });
    expect(veil.style.gridColumn).toBe(`${bin.gridCol} / span ${bin.gridColSpan}`);
    expect(veil.style.gridRow).toBe(`${bin.gridRowStart} / span ${bin.gridRowSpan}`);
  });

  it('draws a shaped ghost and veil by the shape, so a bin in its empty cells shows', () => {
    // A 2x2 L: its back-right 1x1 unit is empty.
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const shaped = createTestBin({
      id: binId('shaped'),
      x: gridUnits(0),
      y: gridUnits(2),
      width: gridUnits(2),
      depth: gridUnits(2),
      cellMask,
    });
    useLayoutStore.setState({ layout: createTestLayout({ bins: [shaped] }) });
    showProposedBins({
      bins: [ghost({ width: gridUnits(2), depth: gridUnits(2), cellMask, halfTurned: true })],
      leaving: [shaped.id],
    });
    const root = draw();
    const [box] = ghosts(root);
    expect(box.style.border).toBe('');
    expect(box.style.backgroundColor).toBe('');
    expect(box.querySelector('[data-testid="bin-shape-fill"]')).not.toBeNull();
    const [veil] = veils(root);
    expect(veil.style.backgroundColor).toBe('');
    expect(veil.querySelector('[data-testid="bin-shape-fill"]')).not.toBeNull();
  });

  it("turns a shaped ghost's label to fit the shape's largest rectangle", () => {
    // 2x2: the left 1x2 column and a half-unit strip at the front, so the largest rectangle is tall.
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    showProposedBins({
      bins: [ghost({ width: gridUnits(2), depth: gridUnits(2), label: 'Pliers', cellMask })],
      leaving: [],
    });
    const { getByText } = render(<ProposedBins cellSize={40} gap={1} />);
    expect(getByText('Pliers').closest('[style*="rotate(-90deg)"]')).not.toBeNull();
  });

  it('skips a leaving id that the layout no longer holds', () => {
    showProposedBins({ bins: [], leaving: [binId('gone')] });
    expect(veils(draw())).toEqual([]);
  });

  it('takes no pointer events and stays out of the accessibility tree', () => {
    showProposedBins({ bins: [ghost()], leaving: [pliers.id] });
    const root = draw();
    for (const mark of [...ghosts(root), ...veils(root)]) {
      expect(mark.style.pointerEvents).toBe('none');
      expect(mark).toHaveAttribute('aria-hidden', 'true');
      expect(mark.hasAttribute('data-bin-id')).toBe(false);
    }
  });

  it('draws a ghost above a selected bin, and the veil under the ghost', () => {
    showProposedBins({ bins: [ghost()], leaving: [pliers.id] });
    const root = draw();
    const ghostZ = Number(ghosts(root)[0].style.zIndex);
    const veilZ = Number(veils(root)[0].style.zIndex);
    expect(veilZ).toBeGreaterThan(40);
    expect(ghostZ).toBeGreaterThan(veilZ);
  });
});

describe('ProposedGrid', () => {
  const drawGrid = (): HTMLElement => render(<ProposedGrid cellSize={40} gap={1} />).container;
  const outline = (root: HTMLElement): HTMLElement | null =>
    root.querySelector<HTMLElement>('[data-proposed-grid]');

  it('draws nothing for a proposal that keeps the grid size', () => {
    showProposedBins({ bins: [ghost()], leaving: [] });
    expect(outline(drawGrid())).toBeNull();
  });

  it('draws the new drawer shape on the lines of the new grid', () => {
    showProposedBins({
      bins: [],
      leaving: [],
      grid: { width: gridUnits(2), depth: gridUnits(2) },
      outline: [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 0, y: 1 },
      ],
    });
    const shape = drawGrid().querySelector('[data-proposed-shape] polygon');
    expect(shape).toHaveAttribute('points', '1.00,82.00 83.00,82.00 1.00,41.00');
  });

  it('outlines the new grid from the front left corner, at the size of a grid of that many units', () => {
    showProposedBins({
      bins: [],
      leaving: [],
      grid: { width: gridUnits(12), depth: gridUnits(9.5) },
    });
    const mark = outline(drawGrid());
    expect(mark).not.toBeNull();
    expect(mark?.style.left).toBe('0px');
    expect(mark?.style.bottom).toBe('0px');
    expect(mark?.style.width).toBe(`${12 * 41 + 1}px`);
    expect(mark?.style.height).toBe(`${9.5 * 41 + 1}px`);
    expect(mark?.style.pointerEvents).toBe('none');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
  });

  it('places the ghosts in the new grid, and the bin grid keeps only the veils', () => {
    showProposedBins({
      bins: [ghost({ x: gridUnits(10), y: gridUnits(9) })],
      leaving: [binId('pliers')],
      grid: { width: gridUnits(12), depth: gridUnits(10) },
    });
    const [mark] = ghosts(drawGrid());
    const bin = calculateBinLayout({
      binX: gridUnits(10),
      binY: gridUnits(9),
      binWidth: gridUnits(2),
      binDepth: gridUnits(1),
      drawerWidth: gridUnits(12),
      drawerDepth: gridUnits(10),
      cellSize: 40,
      gap: 1,
    });
    expect(mark.style.gridColumn).toBe(`${bin.gridCol} / span ${bin.gridColSpan}`);
    expect(mark.style.gridRow).toBe(`${bin.gridRowStart} / span ${bin.gridRowSpan}`);

    const onGrid = draw();
    expect(ghosts(onGrid)).toHaveLength(0);
    expect(veils(onGrid)).toHaveLength(1);
  });
});
