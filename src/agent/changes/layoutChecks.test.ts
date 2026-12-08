import { describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { placedSlant } from '@/shared/utils/placedSlant';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { checkFinding } from '@/agent/contract';
import { checkLayout, checkOpenLayout } from './layoutChecks';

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

  describe('on the print bed', () => {
    const big = { width: gridUnits(7), depth: gridUnits(7) };
    const none = (): undefined => undefined;
    const bed = (bins: Bin[], printBedDepth?: number): Layout =>
      createTestLayout({
        drawer: { width: gridUnits(16), depth: gridUnits(8), height: heightUnits(6) },
        printBedSize: mm(256),
        printBedDepth: printBedDepth === undefined ? undefined : mm(printBedDepth),
        bins,
      });

    it('finds the bins larger than the bed: a warning for pieces, a problem for a design that prints whole', () => {
      const layout = bed([
        createTestBin({ id: binId('a'), label: 'Tray', ...big }),
        createTestBin({
          id: binId('b'),
          label: 'Case',
          x: gridUnits(7),
          ...big,
          linkedDesignId: designId('whole'),
        }),
        createTestBin({ id: binId('c'), label: 'Small', x: gridUnits(14) }),
        createTestBin({ id: binId('s'), label: 'Spare', layerId: STAGING_ID, ...big }),
      ]);
      const findings = checkOpenLayout(layout, (id) =>
        id === 'whole' ? { keptWhole: true } : undefined
      );
      expect(findings).toEqual([
        { code: 'binsOverBed', severity: 'problem', count: 1, mm: 256, names: ['Case'] },
        { code: 'binsInStash', severity: 'warning', count: 1, names: ['Spare'] },
        { code: 'binsSplitForBed', severity: 'warning', count: 1, mm: 256, names: ['Tray'] },
      ]);
      for (const found of findings) expect(checkFinding.safeParse(found).success).toBe(true);
      // With no fact about the design, the bin prints in pieces.
      expect(checkOpenLayout(layout, none).map((found) => found.code)).toEqual([
        'binsInStash',
        'binsSplitForBed',
      ]);
      // A layout file gives no fact about its designs, so its check leaves the bed out.
      expect(checkLayout(layout).map((found) => found.code)).toEqual(['binsInStash']);
    });

    it('reads a slanted bin as one that prints whole, as the print list does', () => {
      const rack = createTestBin({
        id: binId('a'),
        label: 'Rack',
        ...big,
        slant: { angleDeg: 20, side: 'back' },
      });
      expect(checkOpenLayout(bed([rack]), none)).toEqual([
        { code: 'binsOverBed', severity: 'problem', count: 1, mm: 256, names: ['Rack'] },
      ]);
    });

    it('charges the lean of a slanted bin, which reaches past its footprint', () => {
      // 6 units are 252 mm, which fits the bed. The top of the lean reaches further.
      const six = { width: gridUnits(6), depth: gridUnits(6), height: heightUnits(6) };
      const upright = createTestBin({ id: binId('a'), label: 'Rack', ...six });
      expect(checkOpenLayout(bed([upright]), none)).toEqual([]);
      const leaned = { ...upright, slant: { angleDeg: 30, side: 'back' as const } };
      expect(checkOpenLayout(bed([leaned]), none)).toEqual([
        { code: 'binsOverBed', severity: 'problem', count: 1, mm: 256, names: ['Rack'] },
      ]);
      const slight = { ...upright, slant: { angleDeg: 2, side: 'back' as const } };
      expect(checkOpenLayout(bed([slight]), none)).toEqual([]);
    });

    it('passes a bin that fits the bed turned or at an angle, as the grid does', () => {
      const long = createTestBin({ id: binId('l'), label: 'Long', width: gridUnits(7) });
      expect(checkOpenLayout(bed([long]), none)).toEqual([]);
      const turned = createTestBin({ id: binId('t'), width: gridUnits(4), depth: gridUnits(6) });
      expect(checkOpenLayout(bed([turned], 180), none)).toEqual([]);
    });

    it("charges the overhang of the bin's design", () => {
      const snug = createTestBin({
        id: binId('o'),
        label: 'Snug',
        width: gridUnits(6),
        depth: gridUnits(6),
        linkedDesignId: designId('wide'),
      });
      const overhang = { enabled: true, left: 3, right: 3, front: 3, back: 3 };
      expect(checkOpenLayout(bed([snug]), none)).toEqual([]);
      expect(checkOpenLayout(bed([snug]), () => ({ overhang }))).toEqual([
        expect.objectContaining({ code: 'binsSplitForBed', names: ['Snug'] }),
      ]);
    });

    it('gives no bed size for a bed that is not square', () => {
      const [found] = checkOpenLayout(bed([createTestBin({ id: binId('a'), ...big })], 210), none);
      expect(found).toMatchObject({ code: 'binsSplitForBed' });
      expect(found).not.toHaveProperty('mm');
    });
  });

  it('finds nothing in a layout that follows the rules', () => {
    expect(checkLayout(createTestLayout({ bins: [createTestBin()] }))).toEqual([]);
  });
});
