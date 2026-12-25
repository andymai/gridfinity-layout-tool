import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { binId, gridUnits, heightUnits, mm } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { ExtendAllEdgeBins } from './ExtendAllEdgeBins';

const edge = (id: string, y: number, extendToMargin: boolean) =>
  createTestBin({
    id: binId(id),
    x: gridUnits(0),
    y: gridUnits(y),
    width: gridUnits(1),
    depth: gridUnits(1),
    extendToMargin,
  });

function renderWith(first: boolean, second: boolean): void {
  const bins = [edge('a', 0, first), edge('b', 1, second)];
  useLayoutStore.setState({
    layout: createTestLayout({
      drawer: { width: gridUnits(4), depth: gridUnits(3), height: heightUnits(12) },
      baseplateParams: {
        magnetHoles: false,
        magnetDiameter: mm(6),
        magnetDepth: mm(2),
        paddingLeft: mm(8),
        paddingRight: mm(0),
        paddingFront: mm(0),
        paddingBack: mm(0),
      },
      bins,
    }),
  });
  render(<ExtendAllEdgeBins selected={[bins[0]]} variant="desktop" />);
}

describe('ExtendAllEdgeBins', () => {
  beforeEach(resetAllStores);

  it('shows while another edge bin does not extend', () => {
    renderWith(true, false);
    expect(screen.getByRole('button', { name: /extend all edge bins/i })).toBeInTheDocument();
  });

  it('hides when the switch of the selected bin is all that is left', () => {
    renderWith(false, true);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
