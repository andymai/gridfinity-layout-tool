import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { STAGING_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import type { Bin } from '@/core/types';
import { createTestKnifePair, createTestLayout, resetAllStores } from '@/test/testUtils';
import { BinContextMenu } from './BinContextMenu';

beforeEach(resetAllStores);

function press(label: string): Bin[] {
  const pair = createTestKnifePair();
  useLayoutStore.setState({ layout: createTestLayout({ bins: [...pair] }) });
  render(<BinContextMenu bin={pair[1]} position={{ x: 0, y: 0 }} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText(label));
  return useLayoutStore.getState().layout.bins;
}

describe('BinContextMenu on one half of a knife block pair', () => {
  it('deletes both halves', () => {
    expect(press('Delete')).toEqual([]);
  });

  it('stashes both halves', () => {
    expect(press('To stash').map((bin) => bin.layerId)).toEqual([STAGING_ID, STAGING_ID]);
  });

  it('turns both halves together', () => {
    expect(press('Rotate').map(({ x, y }) => [x, y])).toEqual([
      [0, 4],
      [0, 2],
    ]);
  });

  it('duplicates the block for its rest', () => {
    const copy = press('Duplicate').at(-1);
    expect(copy).toMatchObject({ width: 1, depth: 3, linkedDesignId: 'knives' });
    expect(copy).not.toHaveProperty('pairRole');
  });
});
