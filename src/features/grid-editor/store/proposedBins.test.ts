import { beforeEach, describe, expect, it } from 'vitest';
import { binId, gridUnits } from '@/core/types';
import { clearProposedBins, showProposedBins, useProposedBins } from './proposedBins';
import type { ProposedBin } from './proposedBins';

const ghost = (id: string, layerId: string): ProposedBin => ({
  id,
  layerId,
  x: gridUnits(0),
  y: gridUnits(0),
  width: gridUnits(1),
  depth: gridUnits(1),
  label: id,
  color: '#3b82f6',
});

describe('the proposed bins of the grid', () => {
  beforeEach(() => clearProposedBins());

  it('shows one proposal at a time, and clears it', () => {
    expect(useProposedBins.getState().proposal).toBeNull();
    showProposedBins({ bins: [ghost('a', 'l1')], leaving: [] });
    const second = { bins: [ghost('b', 'l1')], leaving: [binId('x')] };
    showProposedBins(second);
    expect(useProposedBins.getState().proposal).toBe(second);
    clearProposedBins();
    expect(useProposedBins.getState().proposal).toBeNull();
  });

  it('tells no listener of a clear when nothing shows', () => {
    let told = 0;
    const stop = useProposedBins.subscribe(() => told++);
    clearProposedBins();
    stop();
    expect(told).toBe(0);
  });
});
