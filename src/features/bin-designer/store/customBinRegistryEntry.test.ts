import { beforeEach, describe, expect, it } from 'vitest';
import { designId } from '@/core/types';
import type { DesignSlantFacts } from '@/core/types';
import type { SeatedLidFacts } from '@/shared/utils/linkedRise';
import { loadRegistry, upsertRegistryEntry, type CustomBinRef } from './customBinRegistry';

function makeRef(id: string, name = 'Test Bin'): CustomBinRef {
  return {
    id: designId(id),
    name,
    width: 2,
    depth: 2,
    height: 3,
    updatedAt: '2026-01-22T00:00:00.000Z',
  };
}

describe('what a stored entry keeps', () => {
  beforeEach(() => localStorage.clear());

  interface FullEntry extends Required<CustomBinRef> {
    readonly seatedLid: Required<SeatedLidFacts>;
    readonly slant: Required<DesignSlantFacts>;
  }
  const FULL: FullEntry = {
    id: designId('full'),
    name: 'Every fact',
    width: 2.5,
    depth: 1.5,
    height: 6,
    fractionalEdgeX: 'start',
    fractionalEdgeY: 'end',
    fractionalEdgeManualX: true,
    fractionalEdgeManualY: false,
    halfSockets: true,
    kind: 'toolRack',
    assembledRiseMm: 47.4,
    lowProfileRiseDeltaMm: 1.1,
    riseHeightUnits: 5.5,
    trayExtraHeightMm: 3,
    nestingMagnetMm: 2,
    raisedTrayMagnetMm: 4,
    seatedLid: {
      hinged: true,
      stackableTop: true,
      plateMm: 2.4,
      extraHeightMm: 5,
      heightUnits: 2,
    },
    socketless: true,
    hasLip: false,
    splitToFitBed: false,
    splitGrid: { halfSockets: true, latticeX: 'half', latticeY: 'grid', solid: true },
    splitMode: 'gridLines',
    lowFront: 'left',
    cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    overhangMm: { left: 1, right: 2, front: 3, back: 4 },
    knifeRest: { side: 'left', alongU: 3, crossU: 2, heightU: 4, gapMm: 12 },
    slant: {
      config: { angleDeg: 30, side: 'back', endSupport: true },
      blocked: true,
      baseOnly: true,
      extraWallMm: 6,
      gridUnitMm: 40,
      gridUnitMmY: 41,
      heightUnitMm: 8,
    },
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  const REFUSED = ['id', 'name', 'width', 'depth', 'height', 'updatedAt'] as const;
  const NOT_BOOLEAN = [null, 1, 'true'];
  const NOT_POSITIVE = [null, '3', 0, -1];
  /** `undefined` stands for a field that the record does not have. */
  const BAD: Readonly<Record<keyof CustomBinRef, readonly unknown[]>> = {
    id: [undefined, null, 42],
    name: [undefined, null, 42],
    width: [undefined, null, '2'],
    depth: [undefined, null, '2'],
    height: [undefined, null, '3'],
    updatedAt: [undefined, null, 1766700000000],
    fractionalEdgeX: [null, 'left', true],
    fractionalEdgeY: [null, 'left', true],
    fractionalEdgeManualX: NOT_BOOLEAN,
    fractionalEdgeManualY: NOT_BOOLEAN,
    halfSockets: NOT_BOOLEAN,
    kind: [null, 'hologram', 1],
    assembledRiseMm: NOT_POSITIVE,
    lowProfileRiseDeltaMm: [...NOT_POSITIVE, 30, 45],
    riseHeightUnits: [null, '3', -1],
    trayExtraHeightMm: [null, '3', -1],
    nestingMagnetMm: NOT_POSITIVE,
    raisedTrayMagnetMm: NOT_POSITIVE,
    seatedLid: [null, 'lid', {}, { plateMm: 2 }, { plateMm: '2', extraHeightMm: 0 }],
    socketless: NOT_BOOLEAN,
    hasLip: NOT_BOOLEAN,
    splitToFitBed: [null, true, 0, 'no'],
    splitGrid: [
      null,
      true,
      { halfSockets: false, latticeX: 'grid', latticeY: 'grid' },
      { halfSockets: false, latticeX: 'diagonal', latticeY: 'grid', solid: false },
    ],
    splitMode: [null, 3, 'diagonal'],
    lowFront: [null, true, 'top'],
    cellMask: [
      null,
      'L',
      { cols: 2, rows: 2, cells: [1, 0] },
      { cols: 2, rows: 2, cells: [1, 1, 1, 1] },
    ],
    overhangMm: [null, 42, {}, { left: 0, right: 0, front: 0, back: 0 }, { left: -3 }],
    knifeRest: [
      null,
      'left',
      { ...FULL.knifeRest, side: 'top' },
      { ...FULL.knifeRest, alongU: 0 },
      { ...FULL.knifeRest, crossU: '2' },
      { ...FULL.knifeRest, heightU: undefined },
    ],
    slant: [null, 'tilted', {}, { config: 'tilted', blocked: 'yes', baseOnly: 1, gridUnitMm: 0 }],
  };

  function store(...entries: readonly unknown[]): void {
    localStorage.setItem('gridfinity-custom-bins-v1', JSON.stringify(entries));
  }

  it('keeps every fact when the list is saved again for another design', () => {
    upsertRegistryEntry(FULL);
    upsertRegistryEntry(makeRef('other'));
    upsertRegistryEntry(makeRef('other', 'Renamed'));
    expect(loadRegistry()).toStrictEqual([FULL, makeRef('other', 'Renamed')]);
  });

  it.each(Object.entries(BAD).flatMap(([field, values]) => values.map((bad) => ({ field, bad }))))(
    'leaves out only the bad fact, or refuses the entry: $field $bad',
    ({ field, bad }) => {
      const stored: Record<string, unknown> = { ...makeRef('d1'), assembledRiseMm: 30 };
      store({ ...stored, [field]: bad }, makeRef('next'));
      const { [field]: _bad, ...rest } = stored;
      const refused = REFUSED.some((required) => required === field);
      expect(loadRegistry()).toStrictEqual(refused ? [makeRef('next')] : [rest, makeRef('next')]);
    }
  );

  it.each<[keyof CustomBinRef, unknown]>([
    ['name', ''],
    ['width', 0],
    ['fractionalEdgeManualX', false],
    ['halfSockets', false],
    ['riseHeightUnits', 0],
    ['trayExtraHeightMm', 0],
    ['socketless', false],
  ])('keeps %s when it is %j', (field, value) => {
    store({ ...makeRef('d1'), [field]: value });
    expect(loadRegistry()).toStrictEqual([{ ...makeRef('d1'), [field]: value }]);
  });

  it.each<[keyof CustomBinRef, unknown, unknown]>([
    ['overhangMm', { left: 5, right: 'wide', front: -1 }, { left: 5, right: 0, front: 0, back: 0 }],
    ['knifeRest', { ...FULL.knifeRest, gapMm: undefined }, { ...FULL.knifeRest, gapMm: 21 }],
    ['knifeRest', { ...FULL.knifeRest, gapMm: 'wide' }, { ...FULL.knifeRest, gapMm: 21 }],
    ['knifeRest', { ...FULL.knifeRest, gapMm: 0 }, { ...FULL.knifeRest, gapMm: 0 }],
    [
      'seatedLid',
      { plateMm: 2, extraHeightMm: 0, hinged: 'yes', stackableTop: 1, heightUnits: '2' },
      { plateMm: 2, extraHeightMm: 0 },
    ],
    ['slant', { config: { angleDeg: -1, side: 'left' }, baseOnly: true }, { baseOnly: true }],
    [
      'slant',
      { ...FULL.slant, extraWallMm: -2, extra: 1 },
      { ...FULL.slant, extraWallMm: undefined },
    ],
  ])('reads the usable part of %s %j', (field, stored, read) => {
    store({ ...makeRef('d1'), [field]: stored });
    expect(loadRegistry()).toEqual([{ ...makeRef('d1'), [field]: read }]);
  });

  it('needs a usable rise for the low-profile delta', () => {
    store({ ...makeRef('d1'), lowProfileRiseDeltaMm: 1.1 });
    expect(loadRegistry()).toStrictEqual([makeRef('d1')]);
  });

  // JSON has no Infinity, but it reads a number this large as one.
  it.each([
    '"assembledRiseMm":1e999',
    '"overhangMm":{"left":1e999}',
    '"knifeRest":{"side":"left","alongU":1e999,"crossU":2,"heightU":4,"gapMm":12}',
    '"slant":{"extraWallMm":1e999}',
  ])('leaves out an endless number: %s', (field) => {
    const entry = JSON.stringify(makeRef('d1'));
    localStorage.setItem('gridfinity-custom-bins-v1', `[${entry.slice(0, -1)},${field}}]`);
    expect(loadRegistry()).toStrictEqual([makeRef('d1')]);
  });
});
