import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Footprint, SizeSet } from '@/features/bin-designer/batchExport/sizeSet';
import { FootprintGrid } from './FootprintGrid';

const footprint = (width: number, depth: number, state: Footprint['state']): Footprint => ({
  key: `${width}x${depth}`,
  width,
  depth,
  state,
  turned: false,
});

const set: SizeSet = {
  widths: [1, 2],
  depths: [1, 2],
  heights: [3],
  footprints: [
    footprint(1, 1, 'blocked'),
    footprint(2, 1, 'off'),
    footprint(1, 2, 'on'),
    footprint(2, 2, 'on'),
  ],
  sizes: [],
  unbuildable: [],
};

describe('FootprintGrid', () => {
  it('names each footprint and says which ones are on', () => {
    render(<FootprintGrid set={set} disabled={false} onFlip={vi.fn()} />);
    expect(screen.getByRole('button', { name: '2 × 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '2 × 1' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '1 × 1: cannot be built' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
  });

  it('turns a footprint on or off at a click, but not one that cannot be built', () => {
    const onFlip = vi.fn();
    render(<FootprintGrid set={set} disabled={false} onFlip={onFlip} />);
    fireEvent.click(screen.getByRole('button', { name: '2 × 1' }));
    fireEvent.click(screen.getByRole('button', { name: '1 × 1: cannot be built' }));
    expect(onFlip).toHaveBeenCalledExactlyOnceWith('2x1');
  });

  it('is one tab stop that the arrow keys move through', () => {
    render(<FootprintGrid set={set} disabled={false} onFlip={vi.fn()} />);
    const cells = screen.getAllByRole('button');
    expect(cells.map((cell) => cell.tabIndex)).toEqual([0, -1, -1, -1]);
    cells[0].focus();
    fireEvent.keyDown(cells[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cells[2]);
    fireEvent.keyDown(cells[2], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cells[3]);
    fireEvent.keyDown(cells[3], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cells[3]);
    expect(cells.map((cell) => cell.tabIndex)).toEqual([-1, -1, -1, 0]);
  });
});
