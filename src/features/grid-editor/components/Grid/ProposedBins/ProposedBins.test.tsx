import { beforeEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { useLayoutStore, useSelectionStore } from '@/core/store';
import { binId, gridUnits, layerId } from '@/core/types';
import { clearProposedBins, showProposedBins } from '@/features/grid-editor/store/proposedBins';
import type { ProposedBin } from '@/features/grid-editor/store/proposedBins';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { calculateBinLayout } from '../Bin/calculateBinLayout';
import { ProposedBins } from './ProposedBins';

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
