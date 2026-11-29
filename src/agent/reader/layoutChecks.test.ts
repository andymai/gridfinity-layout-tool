import { describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { binId, gridUnits, heightUnits } from '@/core/types';
import { placedSlant } from '@/shared/utils/placedSlant';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { checkFinding } from '@/agent/contract';
import { checkLayout } from './layoutChecks';

describe('checkLayout', () => {
  it('finds bins that overlap, sit off the drawer, are too tall, or wait in the stash', () => {
    const layout = createTestLayout({
      drawer: { width: gridUnits(4), depth: gridUnits(3), height: heightUnits(6) },
      bins: [
        createTestBin({ id: binId('a'), label: 'Pliers', width: gridUnits(2) }),
        createTestBin({ id: binId('b'), label: 'Tape', x: gridUnits(1) }),
        createTestBin({ id: binId('c'), label: 'Long', x: gridUnits(3), width: gridUnits(2) }),
        createTestBin({ id: binId('d'), label: 'Tall', y: gridUnits(2), height: heightUnits(9) }),
        createTestBin({ id: binId('e'), label: 'Spare', layerId: STAGING_ID }),
      ],
    });
    const findings = checkLayout(layout);
    expect(findings).toEqual([
      { code: 'binsOverlap', severity: 'problem', count: 2, names: ['Pliers', 'Tape'] },
      { code: 'binOutOfDrawer', severity: 'problem', count: 1, names: ['Long'] },
      { code: 'binTooTall', severity: 'problem', count: 1, names: ['Tall'] },
      { code: 'binsInStash', severity: 'warning', count: 1, names: ['Spare'] },
    ]);
    for (const found of findings) expect(checkFinding.safeParse(found).success).toBe(true);
  });

  it('finds a slanted bin whose end support runs into another bin', () => {
    const layout = createTestLayout({
      drawer: { width: gridUnits(6), depth: gridUnits(6), height: heightUnits(20) },
      bins: [
        createTestBin({
          id: binId('lean'),
          label: 'Lean',
          width: gridUnits(2),
          height: heightUnits(12),
          slant: { angleDeg: 45, side: 'back', endSupport: true },
        }),
        createTestBin({ id: binId('next'), label: 'Next', y: gridUnits(1), width: gridUnits(2) }),
      ],
    });
    expect(placedSlant(layout.bins[0], layout)?.support).toMatchObject({ y: 1 });
    expect(checkLayout(layout)).toContainEqual(
      expect.objectContaining({ code: 'binsOverlap', names: expect.arrayContaining(['Lean']) })
    );
  });

  it('finds nothing in a layout that follows the rules', () => {
    expect(checkLayout(createTestLayout({ bins: [createTestBin()] }))).toEqual([]);
  });
});
