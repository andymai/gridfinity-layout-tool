import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { binId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { ExtendAllEdgeBins } from '../ExtendAllEdgeBins';
import { ExtendSelectionToggle } from './ExtendSelectionToggle';

const at = (id: string, x: number): Bin =>
  createTestBin({
    id: binId(id),
    x: gridUnits(x),
    y: gridUnits(1),
    width: gridUnits(1),
    depth: gridUnits(1),
  });

const bins = (...ids: string[]): Bin[] =>
  useLayoutStore.getState().layout.bins.filter((bin) => ids.includes(bin.id));
const extended = (): string[] =>
  useLayoutStore
    .getState()
    .layout.bins.filter((bin) => bin.extendToMargin === true)
    .map((bin) => bin.id);

function Selection({ ids }: { ids: string[] }) {
  useLayoutStore((s) => s.layout.bins);
  return (
    <>
      <ExtendSelectionToggle selected={bins(...ids)} variant="desktop" />
      <ExtendAllEdgeBins selected={bins(...ids)} variant="desktop" />
    </>
  );
}

const toggle = (): HTMLElement =>
  screen.getByRole('switch', { name: /extend into drawer margin/i });

beforeEach(() => {
  resetAllStores();
  useLayoutStore.setState({
    layout: createTestLayout({
      drawer: { width: gridUnits(4), depth: gridUnits(3), height: heightUnits(12) },
      baseplateParams: {
        magnetHoles: false,
        magnetDiameter: mm(6),
        magnetDepth: mm(2),
        paddingLeft: mm(8),
        paddingRight: mm(8),
        paddingFront: mm(0),
        paddingBack: mm(0),
      },
      bins: [at('left', 0), at('inner', 1), at('right', 3)],
    }),
  });
});

describe('extending a selection into the drawer margin', () => {
  it('extends the selected edge bins, and turns them off again', () => {
    render(<Selection ids={['left', 'right']} />);
    fireEvent.click(toggle());
    expect(extended()).toEqual(['left', 'right']);
    expect(toggle()).toBeChecked();
    fireEvent.click(toggle());
    expect(extended()).toEqual([]);
  });

  it('says that only the edge bins of the selection extend', () => {
    render(<Selection ids={['left', 'inner']} />);
    expect(screen.getByText(/only the selected bins/i)).toBeInTheDocument();
    fireEvent.click(toggle());
    expect(extended()).toEqual(['left']);
  });

  it('shows nothing for a selection away from the padded edges', () => {
    render(<Selection ids={['inner']} />);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('extends every edge bin of the layout, then has nothing left to offer', () => {
    render(<Selection ids={['left']} />);
    fireEvent.click(screen.getByRole('button', { name: /extend all edge bins/i }));
    expect(extended()).toEqual(['left', 'right']);
    expect(screen.queryByRole('button', { name: /extend all edge bins/i })).toBeNull();
  });
});
