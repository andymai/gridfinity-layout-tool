import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { useInteractionStore, useLayoutStore, useSelectionStore } from '@/core/store';
import { binId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin } from '@/core/types';
import { clearProposedBins, showProposedBins } from '@/features/grid-editor/store/proposedBins';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { SelectedBinAction } from './SelectedBinAction';

const responsive = vi.hoisted(() => ({ isTouchDevice: false }));
vi.mock('@/shared/hooks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useResponsive: () => ({ isTouchDevice: responsive.isTouchDevice }),
}));

const CELL = 80;

const big = createTestBin({
  id: binId('big'),
  label: 'Screwdrivers',
  width: gridUnits(3),
  depth: gridUnits(2),
});
const narrow = createTestBin({ id: binId('narrow'), x: gridUnits(4), depth: gridUnits(2) });
const upper = createTestBin({
  id: binId('upper'),
  layerId: layerId('layer2'),
  width: gridUnits(2),
  depth: gridUnits(2),
});

const renderAction = vi.fn((bin: Bin) => <span data-testid="action">{bin.id}</span>);

function draw(cellSize = CELL): HTMLElement {
  return render(<SelectedBinAction cellSize={cellSize} gap={1} render={renderAction} />).container;
}

function slot(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('[data-selected-bin-action] > div');
}

function useBins(bins: Bin[]): void {
  useLayoutStore.setState({
    layout: createTestLayout({
      bins,
      layers: [
        { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ],
    }),
  });
}

function select(...ids: Bin['id'][]): void {
  useSelectionStore.setState({ selectedBinIds: ids });
}

beforeEach(() => {
  resetAllStores();
  clearProposedBins();
  renderAction.mockClear();
  responsive.isTouchDevice = false;
  useBins([big, narrow, upper]);
  useSelectionStore.setState({ activeLayerId: layerId('layer1') });
});

describe('SelectedBinAction', () => {
  it('shows the action on the one selected bin, in that bin’s grid place', () => {
    select(big.id);
    const root = draw();
    const cell = root.querySelector<HTMLElement>('[data-selected-bin-action]');
    expect(cell?.dataset.selectedBinAction).toBe('big');
    expect(cell?.style.gridColumn).toBe('1 / span 3');
    expect(renderAction).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'big' }));
  });

  it('shows nothing with no selection or with two bins selected', () => {
    expect(slot(draw())).toBeNull();
    select(big.id, narrow.id);
    expect(slot(draw())).toBeNull();
  });

  it('shows nothing for a selected bin on another layer', () => {
    select(upper.id);
    expect(slot(draw())).toBeNull();
  });

  it('hides while a pointer action, placement, paint or a proposal runs', () => {
    select(big.id);
    useInteractionStore.setState({ paintSize: { width: gridUnits(1), depth: gridUnits(1) } });
    expect(slot(draw())).toBeNull();
    useInteractionStore.setState({ paintSize: null });

    useInteractionStore.setState({
      interaction: {
        type: 'drag',
        binIds: [big.id],
        startCoord: { x: gridUnits(0), y: gridUnits(0) },
        currentCoord: { x: gridUnits(0), y: gridUnits(0) },
        valid: true,
        isOverGrid: true,
      },
    });
    expect(slot(draw())).toBeNull();
    useInteractionStore.setState({ interaction: null });

    useInteractionStore
      .getState()
      .startPlacement(
        { source: 'tray', layoutId: null, name: 'Deep tray', height: heightUnits(3) },
        { x: gridUnits(5), y: gridUnits(5), width: gridUnits(1), depth: gridUnits(1) }
      );
    expect(slot(draw())).toBeNull();
    useInteractionStore.getState().endPlacement();

    showProposedBins({ bins: [], leaving: [big.id] });
    expect(slot(draw())).toBeNull();
    clearProposedBins();

    expect(slot(draw())).not.toBeNull();
  });

  it('keeps clear of the resize handles that reach into the bin', () => {
    select(big.id);
    expect(slot(draw())?.style).toMatchObject({ top: '24px', right: '24px' });
  });

  it('sits at the corner when the handles sit outside the bin', () => {
    select(narrow.id);
    expect(slot(draw())?.style).toMatchObject({ top: '4px', right: '4px' });
  });

  it('sits at the corner of a locked bin, which has no handles', () => {
    useBins([{ ...big, locked: true }]);
    select(big.id);
    expect(slot(draw())?.style).toMatchObject({ top: '4px', right: '4px' });
  });

  it('sits under the resting chip of a bin with no handles inside', () => {
    useBins([
      createTestBin({ id: binId('base'), width: gridUnits(2), depth: gridUnits(2) }),
      { ...upper, width: gridUnits(1) },
    ]);
    useSelectionStore.setState({ activeLayerId: layerId('layer2') });
    select(upper.id);
    expect(slot(draw())?.style).toMatchObject({ top: '20px', right: '4px' });
  });

  it('shows nothing on a bin too small to hold the action', () => {
    select(narrow.id);
    expect(slot(draw(24))).toBeNull();
  });

  it('shows nothing when the shape leaves the bin’s top-right corner empty', () => {
    const backRightEmpty = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const shaped = { ...big, width: gridUnits(2), cellMask: backRightEmpty };
    useBins([shaped]);
    select(big.id);
    expect(slot(draw())).toBeNull();

    const frontRightEmpty = {
      ...backRightEmpty,
      cells: [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1] as (0 | 1)[],
    };
    useBins([{ ...shaped, cellMask: frontRightEmpty }]);
    expect(slot(draw())?.style).toMatchObject({ top: '4px', right: '4px' });
  });

  // A 2×2 bin whose back rows keep only their right column: half-unit cells, row 0 at the front.
  const thinArm = {
    ...big,
    width: gridUnits(2),
    cellMask: {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 1] as (0 | 1)[],
    },
  };

  it('shows nothing when the action would reach past a thin arm of the shape', () => {
    useBins([thinArm]);
    select(big.id);
    expect(slot(draw(32))).toBeNull();
    expect(slot(draw(CELL))?.style).toMatchObject({ top: '4px', right: '4px' });
  });

  it('keeps the larger touch press area inside the bin', () => {
    responsive.isTouchDevice = true;
    select(narrow.id);
    expect(slot(draw())?.style).toMatchObject({ top: '10px', right: '10px' });
  });

  it('tests the whole touch press area against the shape', () => {
    responsive.isTouchDevice = true;
    useBins([thinArm]);
    select(big.id);
    expect(slot(draw(CELL))).toBeNull();
  });

  it('shows on a touch device when the arm holds the whole press area', () => {
    responsive.isTouchDevice = true;
    useBins([thinArm]);
    select(big.id);
    expect(slot(draw(92))?.style).toMatchObject({ top: '10px', right: '10px' });
  });
});
