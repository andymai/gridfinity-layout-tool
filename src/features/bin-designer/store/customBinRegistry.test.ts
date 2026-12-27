// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  loadRegistry,
  upsertRegistryEntry,
  removeRegistryEntry,
  rebuildRegistry,
  renameRegistryEntry,
  registryAssemblyEntry,
  registryAssemblyFields,
  registryItemEntry,
  registryEdgeFields,
  registryHeightFields,
  registryOverhangFields,
  registrySlantFields,
  registrySplitFields,
  refreshRegistryEntries,
  registerDesign,
  registryParamsEntry,
  subscribeToRegistry,
  type CustomBinRef,
} from './customBinRegistry';
import { _resetAppDataCleared, beginDataClear } from '@/core/storage/dataCleared';
import { designId } from '@/core/types';
import type { DesignSlantFacts } from '@/core/types';
import { isOk } from '@/core/result';
import type { BinParams } from '../types';
import type { ItemEnvelope } from '@/shared/types/item';
import type { AssemblyStructure } from '@/shared/types/assembly';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { assembledHeight } from '@/shared/printSettings/assembledHeight';
import { withSyncedLidHeight } from '@/shared/utils/lidHeightUnits';
import { linkedRiseMm } from '@/shared/utils/linkedRise';
import type { SeatedLidFacts } from '@/shared/utils/linkedRise';
import { DEFAULT_TRAY_BOTTOM } from '../types/base';
import { resolvePullTab } from '@/shared/utils/pullTabPlan';

function makeRef(id: string, name: string = 'Test Bin'): CustomBinRef {
  return {
    id: designId(id),
    name,
    width: 2,
    depth: 2,
    height: 3,
    updatedAt: '2026-01-22T00:00:00.000Z',
  };
}

function refreshOne(id: string, params: BinParams): ReturnType<typeof refreshRegistryEntries> {
  return refreshRegistryEntries([{ id, params }]);
}

describe('customBinRegistry', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('loadRegistry', () => {
    it('returns empty array when no data stored', () => {
      expect(loadRegistry()).toEqual([]);
    });

    it('returns stored entries', () => {
      const refs = [makeRef('bin-1'), makeRef('bin-2')];
      localStorage.setItem('gridfinity-custom-bins-v1', JSON.stringify(refs));
      expect(loadRegistry()).toEqual(refs);
    });

    it('handles corrupted data gracefully', () => {
      localStorage.setItem('gridfinity-custom-bins-v1', 'not json');
      expect(loadRegistry()).toEqual([]);
    });

    it('handles non-array data gracefully', () => {
      localStorage.setItem('gridfinity-custom-bins-v1', JSON.stringify({ foo: 'bar' }));
      expect(loadRegistry()).toEqual([]);
    });

    it('round-trips the optional kind field and drops unknown kinds', () => {
      const mixed = [
        { ...makeRef('mesh-1'), kind: 'importedMesh' },
        { ...makeRef('rack-1'), kind: 'toolRack' },
        { ...makeRef('bad-1'), kind: 'hologram' },
        makeRef('bin-1'),
      ];
      localStorage.setItem('gridfinity-custom-bins-v1', JSON.stringify(mixed));
      const loaded = loadRegistry();
      expect(loaded.find((r) => r.id === 'mesh-1')?.kind).toBe('importedMesh');
      expect(loaded.find((r) => r.id === 'rack-1')?.kind).toBe('toolRack');
      // Unknown kind is stripped, entry itself survives (kind is advisory).
      expect(loaded.find((r) => r.id === 'bad-1')?.kind).toBeUndefined();
      expect(loaded.find((r) => r.id === 'bin-1')?.kind).toBeUndefined();
    });

    it('drops entries that are missing or have wrong-typed fields', () => {
      const mixed = [
        makeRef('bin-1'),
        { id: 'bin-2', name: 'No dimensions' },
        { id: 42, name: 'Numeric id', width: 1, depth: 1, height: 1, updatedAt: 'x' },
        null,
        'not an object',
        makeRef('bin-3'),
      ];
      localStorage.setItem('gridfinity-custom-bins-v1', JSON.stringify(mixed));
      const loaded = loadRegistry();
      expect(loaded.map((r) => r.id)).toEqual(['bin-1', 'bin-3']);
    });

    it('preserves valid fractional-edge fields and drops invalid ones', () => {
      const refs = [
        {
          id: 'bin-1',
          name: 'Edged',
          width: 1.5,
          depth: 2,
          height: 3,
          fractionalEdgeX: 'start',
          fractionalEdgeY: 'nonsense',
          fractionalEdgeManualX: true,
          updatedAt: '2026-01-22T00:00:00.000Z',
        },
      ];
      localStorage.setItem('gridfinity-custom-bins-v1', JSON.stringify(refs));
      const loaded = loadRegistry();
      expect(loaded[0].fractionalEdgeX).toBe('start');
      expect('fractionalEdgeY' in loaded[0]).toBe(false);
      expect(loaded[0].fractionalEdgeManualX).toBe(true);
    });

    it('strips legacy thumbnail field from stored entries', () => {
      const legacyRefs = [
        {
          id: 'bin-1',
          name: 'Old Bin',
          width: 2,
          depth: 2,
          height: 3,
          thumbnail: 'data:image/webp;base64,AAAA',
          updatedAt: '2026-01-22T00:00:00.000Z',
        },
      ];
      localStorage.setItem('gridfinity-custom-bins-v1', JSON.stringify(legacyRefs));
      const loaded = loadRegistry();
      expect(loaded).toHaveLength(1);
      expect(loaded[0].id).toBe('bin-1');
      expect('thumbnail' in loaded[0]).toBe(false);
    });
  });

  describe('what a stored entry keeps', () => {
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

    it.each(
      Object.entries(BAD).flatMap(([field, values]) => values.map((bad) => ({ field, bad })))
    )('leaves out only the bad fact, or refuses the entry: $field $bad', ({ field, bad }) => {
      const stored: Record<string, unknown> = { ...makeRef('d1'), assembledRiseMm: 30 };
      store({ ...stored, [field]: bad }, makeRef('next'));
      const { [field]: _bad, ...rest } = stored;
      const refused = REFUSED.some((required) => required === field);
      expect(loadRegistry()).toStrictEqual(refused ? [makeRef('next')] : [rest, makeRef('next')]);
    });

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
      [
        'overhangMm',
        { left: 5, right: 'wide', front: -1 },
        { left: 5, right: 0, front: 0, back: 0 },
      ],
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

  describe('upsertRegistryEntry', () => {
    it('adds new entry to empty registry', () => {
      upsertRegistryEntry(makeRef('bin-1'));
      expect(loadRegistry()).toHaveLength(1);
      expect(loadRegistry()[0].id).toBe('bin-1');
    });

    it('adds nothing while a data clear runs, which empties the list', () => {
      upsertRegistryEntry(makeRef('bin-1'));
      beginDataClear(false);
      rebuildRegistry([]);
      upsertRegistryEntry(makeRef('bin-1'));
      _resetAppDataCleared();
      expect(loadRegistry()).toEqual([]);
    });

    it('adds new entry alongside existing', () => {
      upsertRegistryEntry(makeRef('bin-1'));
      upsertRegistryEntry(makeRef('bin-2'));
      expect(loadRegistry()).toHaveLength(2);
    });

    it('updates existing entry by id', () => {
      upsertRegistryEntry(makeRef('bin-1', 'Original'));
      upsertRegistryEntry(makeRef('bin-1', 'Updated'));
      const registry = loadRegistry();
      expect(registry).toHaveLength(1);
      expect(registry[0].name).toBe('Updated');
    });

    it('preserves other entries when updating', () => {
      upsertRegistryEntry(makeRef('bin-1', 'First'));
      upsertRegistryEntry(makeRef('bin-2', 'Second'));
      upsertRegistryEntry(makeRef('bin-1', 'Updated First'));
      const registry = loadRegistry();
      expect(registry).toHaveLength(2);
      expect(registry[0].name).toBe('Updated First');
      expect(registry[1].name).toBe('Second');
    });
  });

  describe('removeRegistryEntry', () => {
    it('removes entry by id', () => {
      upsertRegistryEntry(makeRef('bin-1'));
      upsertRegistryEntry(makeRef('bin-2'));
      removeRegistryEntry('bin-1');
      const registry = loadRegistry();
      expect(registry).toHaveLength(1);
      expect(registry[0].id).toBe('bin-2');
    });

    it('no-ops for unknown id', () => {
      upsertRegistryEntry(makeRef('bin-1'));
      removeRegistryEntry('unknown');
      expect(loadRegistry()).toHaveLength(1);
    });

    it('handles empty registry gracefully', () => {
      removeRegistryEntry('anything');
      expect(loadRegistry()).toEqual([]);
    });
  });

  describe('registerDesign', () => {
    const saved = {
      id: designId('d1'),
      name: 'Tray',
      updatedAt: '2026-11-12T00:00:00.000Z',
    };

    it('replaces the entry, so a fact the design lost is gone', () => {
      const overhang = { left: 10, right: 0, front: 0, back: 0, enabled: true };
      registerDesign({ ...saved, params: { ...DEFAULT_BIN_PARAMS, overhang } });
      expect(loadRegistry()[0]?.overhangMm?.left).toBe(10);

      registerDesign({ ...saved, name: 'Renamed', params: DEFAULT_BIN_PARAMS });
      expect(loadRegistry()).toHaveLength(1);
      expect(loadRegistry()[0]?.name).toBe('Renamed');
      expect(loadRegistry()[0]?.overhangMm).toBeUndefined();
    });

    it('writes nothing for a design with neither params nor a structure', () => {
      expect(isOk(registerDesign(saved))).toBe(true);
      expect(loadRegistry()).toEqual([]);
    });
  });

  describe('renameRegistryEntry', () => {
    it('changes the name and keeps every other field as stored', () => {
      const stored: CustomBinRef = {
        ...makeRef('w', 'Before'),
        kind: 'assembly',
        assembledRiseMm: 26.75,
        hasLip: false,
        socketless: false,
        overhangMm: { left: 20, right: 0, front: 0, back: 0 },
      };
      upsertRegistryEntry(stored);
      upsertRegistryEntry(makeRef('other', 'Other'));
      renameRegistryEntry('w', 'After');
      expect(loadRegistry()).toEqual([{ ...stored, name: 'After' }, makeRef('other', 'Other')]);
    });

    it('does not create an entry for an unknown id', () => {
      upsertRegistryEntry(makeRef('bin-1'));
      renameRegistryEntry('unknown', 'Renamed');
      expect(loadRegistry()).toEqual([makeRef('bin-1')]);
    });
  });

  describe('rebuildRegistry', () => {
    it('replaces entire registry', () => {
      upsertRegistryEntry(makeRef('old-1'));
      upsertRegistryEntry(makeRef('old-2'));

      const newRefs = [makeRef('new-1'), makeRef('new-2'), makeRef('new-3')];
      rebuildRegistry(newRefs);

      const registry = loadRegistry();
      expect(registry).toHaveLength(3);
      expect(registry.map((r) => r.id)).toEqual(['new-1', 'new-2', 'new-3']);
    });

    it('can clear registry by passing empty array', () => {
      upsertRegistryEntry(makeRef('bin-1'));
      rebuildRegistry([]);
      expect(loadRegistry()).toEqual([]);
    });
  });

  describe('persistence', () => {
    it('uses correct localStorage key', () => {
      upsertRegistryEntry(makeRef('bin-1'));
      const raw = localStorage.getItem('gridfinity-custom-bins-v1');
      expect(raw).not.toBeNull();
      const parsed = JSON.parse(raw ?? '[]') as Array<{ id: string }>;
      expect(parsed[0].id).toBe('bin-1');
    });
  });

  describe('registryEdgeFields', () => {
    it('projects the fractional-edge fields out of full params', () => {
      expect(
        registryEdgeFields({
          fractionalEdgeX: 'start',
          fractionalEdgeY: 'end',
          fractionalEdgeManualX: true,
          fractionalEdgeManualY: false,
        })
      ).toEqual({
        fractionalEdgeX: 'start',
        fractionalEdgeY: 'end',
        fractionalEdgeManualX: true,
        fractionalEdgeManualY: false,
      });
    });
  });

  describe("the design's shape", () => {
    // A 2x2 L: its back-right 1x1 unit is empty.
    const L = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const FULL = { cols: 4, rows: 4, cells: Array<0 | 1>(16).fill(1) };

    it('records a copy of a custom shape, and nothing for a rectangle', () => {
      const fields = registryEdgeFields({ cellMask: L });
      expect(fields.cellMask).toEqual(L);
      expect(fields.cellMask?.cells).not.toBe(L.cells);
      expect(registryEdgeFields({ cellMask: FULL }).cellMask).toBeUndefined();
    });

    it('drops a stored shape that is not a well-formed custom shape', () => {
      for (const cellMask of [FULL, { cols: 4, rows: 4, cells: [1, 0] }, 'L']) {
        localStorage.setItem(
          'gridfinity-custom-bins-v1',
          JSON.stringify([{ ...makeRef('d1'), cellMask }])
        );
        expect(loadRegistry()[0]).not.toHaveProperty('cellMask');
      }
    });

    it('takes the shape from the stored design at startup', () => {
      upsertRegistryEntry(makeRef('d1'));
      refreshOne('d1', { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, cellMask: L });
      expect(loadRegistry()[0]?.cellMask).toEqual(L);
    });
  });

  describe('geometry metadata', () => {
    it('takes a fresh kind when the writer supplies one', () => {
      upsertRegistryEntry({ ...makeRef('d1'), kind: 'toolRack' });
      upsertRegistryEntry({ ...makeRef('d1'), kind: 'assembly' });

      expect(loadRegistry()[0]?.kind).toBe('assembly');
    });

    it('takes a fresh rise when the writer supplies one', () => {
      upsertRegistryEntry({ ...makeRef('d1'), assembledRiseMm: 64.3 });
      upsertRegistryEntry({ ...makeRef('d1'), assembledRiseMm: 92.1 });

      expect(loadRegistry()[0]?.assembledRiseMm).toBe(92.1);
    });

    it('leaves a new entry without a rise alone', () => {
      upsertRegistryEntry(makeRef('d1'));
      expect(loadRegistry()[0]?.assembledRiseMm).toBeUndefined();
    });

    it('drops a stored rise that is not a usable number', () => {
      localStorage.setItem(
        'gridfinity-custom-bins-v1',
        JSON.stringify([{ ...makeRef('d1'), assembledRiseMm: 'tall' }])
      );
      expect(loadRegistry()[0]?.assembledRiseMm).toBeUndefined();
    });

    it('projects the rise and the socket flag off full params', () => {
      const socketed = registryHeightFields(DEFAULT_BIN_PARAMS);
      expect(socketed.assembledRiseMm).toBeGreaterThan(0);
      expect(socketed.socketless).toBe(false);

      // A flat base has no foot, so it neither nests nor seats on a plate.
      const flat = registryHeightFields({
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
      });
      expect(flat.socketless).toBe(true);
    });

    it('records the standard rise, and the low-profile delta only where it differs', () => {
      expect(registryHeightFields(DEFAULT_BIN_PARAMS).lowProfileRiseDeltaMm).toBeUndefined();

      // A lid's stack grid is a plate pocket, which the low profile shortens.
      const lidded = {
        ...DEFAULT_BIN_PARAMS,
        lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: true },
      };
      const standard = registryHeightFields(lidded);
      const fromLow = registryHeightFields({
        ...lidded,
        base: { ...lidded.base, lowProfile: true },
      });
      expect(standard.lowProfileRiseDeltaMm).toBeCloseTo(1.1, 6);
      // Saved from a low-profile drawer, it still records the standard rise.
      expect(fromLow.assembledRiseMm).toBeCloseTo(standard.assembledRiseMm ?? 0, 6);
      expect(fromLow.lowProfileRiseDeltaMm).toBeCloseTo(1.1, 6);
    });

    it("gives a design's rise in another height unit", () => {
      const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
      const tray = { ...DEFAULT_BIN_PARAMS.base, style: 'lid' as const };
      const trays = (['friction', 'clickRails', 'magnetic'] as const).flatMap((attachment) =>
        [false, true].flatMap((floorAtBed) =>
          [2, 6].map((depth) => ({
            ...DEFAULT_TRAY_BOTTOM,
            attachment,
            floorAtBed,
            extraHeightMm: 3,
            retentionMagnet: { ...DEFAULT_TRAY_BOTTOM.retentionMagnet, depth },
          }))
        )
      );
      const designs: Partial<BinParams>[] = [
        {},
        { extraWallHeightMm: 5 },
        { lid },
        { lid: { ...lid, heightUnits: 1 } },
        { lid: { ...lid, heightUnits: 3 } },
        { lid: { ...lid, heightUnits: 3, stackableTop: true } },
        { lid: { ...lid, heightUnits: 40 } },
        { lid: { ...lid, stackableTop: true } },
        { lid: { ...lid, stackableTop: true, magnetHoles: true, separateStackPlate: false } },
        { lid: { ...lid, extraHeightMm: 5, topThicknessMm: 3 } },
        { lid: { ...lid, tray: { ...lid.tray, enabled: true } } },
        { lid: { ...lid, attachment: 'magnetic' } },
        { lid: { ...lid, attachment: 'slide' } },
        { lid: { ...lid, attachment: 'hinge' } },
        { lid: { ...lid, attachment: 'hinge', stackableTop: true } },
        { lid: { ...lid, attachment: 'hinge', heightUnits: 1 } },
        { lid, pullTab: { ...resolvePullTab(undefined), enabled: true, height: 30 } },
        { base: tray },
        ...trays.map((trayBottom) => ({ base: { ...tray, trayBottom } })),
        ...trays.flatMap((trayBottom) =>
          [1, 3.2, 8].map((depth) => ({
            base: { ...tray, trayBottom },
            lid: { ...lid, enabled: false, retentionMagnet: { ...lid.retentionMagnet, depth } },
          }))
        ),
        ...trays.map((trayBottom) => ({ base: { ...tray, trayBottom }, lid })),
        ...trays.map((trayBottom) => ({
          width: 2,
          depth: 2,
          cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
          base: { ...tray, trayBottom },
        })),
        { base: { ...DEFAULT_BIN_PARAMS.base, tile: true } },
      ];
      const units = [1, 2.5, 3, 4, 5, 6, 7, 10, 22, 50];
      for (const design of designs) {
        for (const savedUnitMm of [3, 7, 22]) {
          const saved = withSyncedLidHeight({
            ...DEFAULT_BIN_PARAMS,
            ...design,
            heightUnitMm: savedUnitMm,
          });
          const ref = {
            ...makeRef('d1'),
            height: saved.height,
            ...registryHeightFields(saved),
            ...registrySlantFields(saved),
          };
          for (const heightUnitMm of units) {
            for (const lowProfile of [false, true]) {
              const placed = withSyncedLidHeight({
                ...saved,
                heightUnitMm,
                base: { ...saved.base, lowProfile: lowProfile || undefined },
              });
              const layout = { heightUnitMm, lowProfileBase: lowProfile };
              expect(linkedRiseMm(ref, layout)).toBeCloseTo(assembledHeight(placed).totalMm, 6);
            }
          }
        }
      }
    });

    it.each([
      { trayExtraHeightMm: 0, nestingMagnetMm: 2 },
      { trayExtraHeightMm: 4, raisedTrayMagnetMm: 6 },
    ])('round-trips the skirt of a tray base through storage: %o', (tray) => {
      localStorage.setItem(
        'gridfinity-custom-bins-v1',
        JSON.stringify([{ ...makeRef('d1'), assembledRiseMm: 30, ...tray }])
      );
      expect(loadRegistry()[0]).toMatchObject(tray);
    });

    it('reads a nesting base that was saved with only its magnet depth', () => {
      const nesting = registryHeightFields({
        ...DEFAULT_BIN_PARAMS,
        base: {
          ...DEFAULT_BIN_PARAMS.base,
          style: 'lid',
          trayBottom: { ...DEFAULT_TRAY_BOTTOM, attachment: 'magnetic', floorAtBed: true },
        },
      });
      const ref = { ...makeRef('d1'), height: DEFAULT_BIN_PARAMS.height, ...nesting };
      const layout = { heightUnitMm: 4 };
      expect(linkedRiseMm({ ...ref, trayExtraHeightMm: undefined }, layout)).toBe(
        linkedRiseMm(ref, layout)
      );
    });

    it('round-trips the low-profile delta through storage', () => {
      localStorage.setItem(
        'gridfinity-custom-bins-v1',
        JSON.stringify([{ ...makeRef('d1'), assembledRiseMm: 30, lowProfileRiseDeltaMm: 1.1 }])
      );
      expect(loadRegistry()[0]?.lowProfileRiseDeltaMm).toBe(1.1);
    });

    it('drops a delta a shorter foot could not produce', () => {
      for (const lowProfileRiseDeltaMm of [-1, 0, 30, 45]) {
        localStorage.setItem(
          'gridfinity-custom-bins-v1',
          JSON.stringify([{ ...makeRef('d1'), assembledRiseMm: 30, lowProfileRiseDeltaMm }])
        );
        expect(loadRegistry()[0]?.lowProfileRiseDeltaMm).toBeUndefined();
      }
    });
  });

  describe('registryAssemblyFields', () => {
    const envelope = { width: 4, depth: 2, gridUnitMm: 42, heightUnitMm: 7 } as ItemEnvelope;
    const structureWith = (parts: unknown[]): AssemblyStructure =>
      ({
        kind: 'assembly',
        schemaVersion: 1,
        base: { floorThickness: 2 },
        mirrorAxis: 'x',
        parts,
      }) as AssemblyStructure;

    it('charges the full rise with no lip and no socketless flag', () => {
      const fields = registryAssemblyFields(envelope, structureWith([]));
      expect(fields.kind).toBe('assembly');
      expect(fields.socketless).toBe(false);
      expect(fields.hasLip).toBe(false);
      expect(fields.assembledRiseMm).toBeCloseTo(GRIDFINITY_SPEC.SOCKET_HEIGHT + 2, 5);
      expect(fields.overhangMm).toBeUndefined();
    });

    it('surfaces a part hanging past the plate as overhangMm', () => {
      const overhung = structureWith([
        {
          id: 'b',
          type: 'block',
          params: { width: 40, depth: 20, height: 20 },
          transform: { x: 0, y: 42, seatZ: 0, rotZDeg: 0 },
          children: [],
        },
      ]);
      const fields = registryAssemblyFields(envelope, overhung);
      expect(fields.overhangMm).toEqual({ left: 20, right: 0, front: 0, back: 0 });
      expect(fields.assembledRiseMm).toBeCloseTo(GRIDFINITY_SPEC.SOCKET_HEIGHT + 2 + 20, 5);
    });
  });

  describe('registryAssemblyEntry', () => {
    const envelope = { width: 4, depth: 2, gridUnitMm: 42, heightUnitMm: 7 } as ItemEnvelope;
    const structure = {
      kind: 'assembly',
      schemaVersion: 1,
      base: { floorThickness: 2 },
      mirrorAxis: 'x',
      parts: [],
    } as AssemblyStructure;
    const saved = {
      id: designId('w'),
      name: 'Workshop build',
      thumbnail: null,
      exportFileNameConfig: null,
      createdAt: '2026-05-19T00:00:00.000Z',
      updatedAt: '2026-05-20T00:00:00.000Z',
    };

    it('builds a full entry for an assembly', () => {
      const entry = registryAssemblyEntry({ ...saved, kind: 'assembly', envelope, structure });
      expect(entry).toMatchObject({
        id: 'w',
        name: 'Workshop build',
        width: 4,
        depth: 2,
        kind: 'assembly',
        hasLip: false,
        updatedAt: '2026-05-20T00:00:00.000Z',
      });
      expect(entry?.assembledRiseMm).toBeCloseTo(GRIDFINITY_SPEC.SOCKET_HEIGHT + 2, 5);
    });

    it('is null for a parametric bin', () => {
      expect(registryAssemblyEntry({ ...saved, params: DEFAULT_BIN_PARAMS })).toBeNull();
    });
  });

  describe('registryItemEntry', () => {
    const envelope = { width: 2, depth: 1.5, gridUnitMm: 42, heightUnitMm: 7 } as ItemEnvelope;
    const saved = {
      id: designId('m'),
      name: 'Parts bin',
      thumbnail: null,
      exportFileNameConfig: null,
      createdAt: '2026-05-19T00:00:00.000Z',
      updatedAt: '2026-05-20T00:00:00.000Z',
    };

    it('builds the entry an import writes for an imported mesh', () => {
      const entry = registryItemEntry({
        ...saved,
        kind: 'importedMesh',
        envelope,
        structure: {
          kind: 'importedMesh',
          heightUnits: 4,
          asset: {
            name: 'parts_bin',
            hash: 'e'.repeat(64),
            triangleCount: 4,
            sizeMm: { x: 83, y: 62, z: 28 },
            bytes: 900,
          },
        },
      });

      expect(entry).toEqual({
        id: 'm',
        name: 'Parts bin',
        width: 2,
        depth: 1.5,
        height: 4,
        kind: 'importedMesh',
        ...registryEdgeFields({}),
        updatedAt: '2026-05-20T00:00:00.000Z',
      });
    });

    it('builds the assembly entry for an assembly, and none for a bin', () => {
      const structure = {
        kind: 'assembly',
        schemaVersion: 1,
        base: { floorThickness: 2 },
        mirrorAxis: 'x',
        parts: [],
      } as AssemblyStructure;
      const assembly = { ...saved, kind: 'assembly' as const, envelope, structure };

      expect(registryItemEntry(assembly)).toEqual(registryAssemblyEntry(assembly));
      expect(registryItemEntry({ ...saved, params: DEFAULT_BIN_PARAMS })).toBeNull();
    });
  });

  describe('design overhang', () => {
    const OVER = { left: 61.5, right: 42, front: 0, back: 0 };

    it('projects the overhang off full params, outward-clamped', () => {
      const fields = registryOverhangFields({
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 61.5, right: 42, front: -5, back: 0, enabled: true },
      });
      expect(fields.overhangMm).toEqual(OVER);
    });

    it('projects nothing when the design has no overhang', () => {
      expect(registryOverhangFields(DEFAULT_BIN_PARAMS).overhangMm).toBeUndefined();
    });

    it('projects nothing when the overhang is turned off', () => {
      const fields = registryOverhangFields({
        ...DEFAULT_BIN_PARAMS,
        overhang: { ...OVER, enabled: false },
      });
      expect(fields.overhangMm).toBeUndefined();
    });

    // A custom shape defines its own footprint, so `deriveDimensions` suppresses
    // the overhang there and the registry must agree.
    it('projects nothing for a partial cell mask', () => {
      const fields = registryOverhangFields({
        ...DEFAULT_BIN_PARAMS,
        overhang: { ...OVER, enabled: true },
        cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
      });
      expect(fields.overhangMm).toBeUndefined();
    });

    it('takes a fresh overhang when the writer supplies one', () => {
      upsertRegistryEntry({ ...makeRef('d1'), overhangMm: OVER });
      upsertRegistryEntry({ ...makeRef('d1'), overhangMm: { ...OVER, left: 10 } });

      expect(loadRegistry()[0]?.overhangMm?.left).toBe(10);
    });

    it.each([
      { label: 'non-numeric sides', stored: { left: 'wide', right: 1, front: 0, back: 0 } },
      { label: 'all zero', stored: { left: 0, right: 0, front: 0, back: 0 } },
      { label: 'not an object', stored: 42 },
    ])('drops a stored overhang with $label', ({ stored }) => {
      localStorage.setItem(
        'gridfinity-custom-bins-v1',
        JSON.stringify([{ ...makeRef('d1'), overhangMm: stored }])
      );
      const back = loadRegistry()[0]?.overhangMm;
      // A partly-valid record keeps its usable sides; a useless one is dropped.
      if (back) expect(back.left).toBe(0);
      else expect(back).toBeUndefined();
    });
  });
  describe('split switch', () => {
    const OFF = { ...DEFAULT_BIN_PARAMS, splitToFitBed: false };

    it('records a design that turns splitting off', () => {
      expect(registrySplitFields(OFF).splitToFitBed).toBe(false);
    });

    it.each([true, 'no', 0, null])('drops a stored %j', (stored) => {
      localStorage.setItem(
        'gridfinity-custom-bins-v1',
        JSON.stringify([{ ...makeRef('d1'), splitToFitBed: stored }])
      );
      expect(loadRegistry()[0]).toBeDefined();
      expect(loadRegistry()[0]?.splitToFitBed).toBeUndefined();
    });

    it('builds a parametric entry with the switch', () => {
      const design = {
        id: designId('d1'),
        name: 'Long',
        params: OFF,
        thumbnail: null,
        exportFileNameConfig: null,
        createdAt: '2026-11-12T00:00:00.000Z',
        updatedAt: '2026-11-12T00:00:00.000Z',
      };
      expect(registryParamsEntry(design)?.splitToFitBed).toBe(false);
    });

    // A sync pull refreshes a known entry from the pulled params alone.
    it('refreshes the switch from a pulled design', () => {
      upsertRegistryEntry(makeRef('d1'));
      refreshOne('d1', OFF);
      expect(loadRegistry()[0]?.splitToFitBed).toBe(false);
      refreshOne('d1', DEFAULT_BIN_PARAMS);
      expect(loadRegistry()[0]?.splitToFitBed).toBeUndefined();
    });
  });

  describe('grid-line split facts', () => {
    const GRID = { ...DEFAULT_BIN_PARAMS, width: 5, depth: 2, splitMode: 'gridLines' as const };
    const FACTS = { halfSockets: false, latticeX: 'grid', latticeY: 'grid', solid: false };

    it('records the foot facts of every design, since the app default can cut it along grid lines', () => {
      expect(registrySplitFields(GRID).splitGrid).toEqual(FACTS);
      expect(registrySplitFields(DEFAULT_BIN_PARAMS).splitGrid).toEqual(FACTS);
    });

    it("records the design's own split mode, and an explicit undefined when it follows the app", () => {
      expect(registrySplitFields(GRID).splitMode).toBe('gridLines');
      expect(registrySplitFields({ ...GRID, splitMode: 'equal' }).splitMode).toBe('equal');
      const fields = registrySplitFields(DEFAULT_BIN_PARAMS);
      expect('splitMode' in fields).toBe(true);
      expect(fields.splitMode).toBeUndefined();
    });

    it('round-trips through storage, and clears the mode on a re-save', () => {
      upsertRegistryEntry({ ...makeRef('d1'), ...registrySplitFields(GRID) });
      expect(loadRegistry()[0]?.splitGrid).toEqual(FACTS);
      expect(loadRegistry()[0]?.splitMode).toBe('gridLines');

      upsertRegistryEntry({ ...makeRef('d1'), ...registrySplitFields(DEFAULT_BIN_PARAMS) });
      expect(loadRegistry()[0]?.splitGrid).toEqual(FACTS);
      expect(loadRegistry()[0]?.splitMode).toBeUndefined();
    });

    it.each(['diagonal', 3, null])('drops a stored split mode %j', (stored) => {
      localStorage.setItem(
        'gridfinity-custom-bins-v1',
        JSON.stringify([{ ...makeRef('d1'), splitMode: stored }])
      );
      expect(loadRegistry()[0]).toBeDefined();
      expect(loadRegistry()[0]?.splitMode).toBeUndefined();
    });

    it.each([
      true,
      { ...FACTS, latticeX: 'diagonal' },
      { halfSockets: false, latticeX: 'grid', latticeY: 'grid' },
    ])('drops a stored %j', (stored) => {
      localStorage.setItem(
        'gridfinity-custom-bins-v1',
        JSON.stringify([{ ...makeRef('d1'), splitGrid: stored }])
      );
      expect(loadRegistry()[0]).toBeDefined();
      expect(loadRegistry()[0]?.splitGrid).toBeUndefined();
    });

    it('refreshes the facts and mode from a pulled design', () => {
      upsertRegistryEntry(makeRef('d1'));
      refreshOne('d1', GRID);
      expect(loadRegistry()[0]?.splitGrid).toEqual(FACTS);
      expect(loadRegistry()[0]?.splitMode).toBe('gridLines');
      refreshOne('d1', {
        ...DEFAULT_BIN_PARAMS,
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
      });
      expect(loadRegistry()[0]?.splitGrid).toEqual({ ...FACTS, solid: true });
      expect(loadRegistry()[0]?.splitMode).toBeUndefined();
    });
  });

  describe('design slant', () => {
    const SLANT = { angleDeg: 40, side: 'back' as const, endSupport: true };

    it("projects the design's slant and extra wall", () => {
      const fields = registrySlantFields({
        ...DEFAULT_BIN_PARAMS,
        slant: SLANT,
        extraWallHeightMm: 6,
      });
      expect(fields).toEqual({ slant: { config: SLANT, extraWallMm: 6 } });
    });

    it("records the design's units only when they are not the defaults", () => {
      const fields = registrySlantFields({ ...DEFAULT_BIN_PARAMS, heightUnitMm: 10 });
      expect(fields).toEqual({ slant: { heightUnitMm: 10 } });
    });

    it('records a design that is a base alone, and reads it back', () => {
      const base = { ...DEFAULT_BIN_PARAMS.base, tile: true };
      const fields = registrySlantFields({ ...DEFAULT_BIN_PARAMS, base });
      expect(fields.slant?.baseOnly).toBe(true);
      upsertRegistryEntry({ ...makeRef('d1'), ...fields });
      expect(loadRegistry()[0]?.slant?.baseOnly).toBe(true);
    });

    it('records a design that keeps any slant off', () => {
      const fields = registrySlantFields({
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 10, right: 0, front: 0, back: 0, enabled: true },
      });
      expect(fields).toEqual({ slant: { blocked: true } });
    });

    it('refreshes the slant facts of a known entry, and leaves unknown designs out', () => {
      upsertRegistryEntry({ ...makeRef('d1'), slant: { blocked: true } });
      refreshOne('d1', { ...DEFAULT_BIN_PARAMS, slant: SLANT });
      expect(loadRegistry()[0]?.slant).toEqual({ config: SLANT });
      refreshOne('d1', DEFAULT_BIN_PARAMS);
      expect(loadRegistry()[0]?.slant).toBeUndefined();
      refreshOne('unknown', { ...DEFAULT_BIN_PARAMS, slant: SLANT });
      expect(loadRegistry()).toHaveLength(1);
    });

    it('builds a parametric entry from the stored design, slant facts included', () => {
      const params = { ...DEFAULT_BIN_PARAMS, width: 3, slant: SLANT };
      const design = {
        id: designId('d1'),
        name: 'Pens',
        params,
        thumbnail: null,
        exportFileNameConfig: null,
        createdAt: '2026-10-18T00:00:00.000Z',
        updatedAt: '2026-10-19T00:00:00.000Z',
      };
      expect(registryParamsEntry(design)).toMatchObject({
        id: 'd1',
        name: 'Pens',
        width: 3,
        slant: { config: SLANT },
        updatedAt: '2026-10-19T00:00:00.000Z',
      });
      const { params: _params, ...withoutParams } = design;
      expect(registryParamsEntry(withoutParams)).toBeNull();
    });

    it('refreshes many entries in one write, and writes nothing when they already match', () => {
      upsertRegistryEntry(makeRef('d1'));
      upsertRegistryEntry(makeRef('d2'));
      upsertRegistryEntry({ ...makeRef('d3'), ...registrySlantFields(DEFAULT_BIN_PARAMS) });
      const notified = vi.fn();
      const unsubscribe = subscribeToRegistry(notified);
      const leaning = { ...DEFAULT_BIN_PARAMS, slant: SLANT };
      const designs = [
        { id: 'd1', params: leaning },
        { id: 'd2', params: { ...DEFAULT_BIN_PARAMS, extraWallHeightMm: 4 } },
        { id: 'unknown', params: leaning },
      ];

      refreshRegistryEntries(designs);
      expect(notified).toHaveBeenCalledTimes(1);
      expect(loadRegistry().map((r) => [r.id, r.slant])).toEqual([
        ['d1', { config: SLANT }],
        ['d2', { extraWallMm: 4 }],
        ['d3', undefined],
      ]);

      refreshRegistryEntries(designs);
      expect(notified).toHaveBeenCalledTimes(1);
      unsubscribe();
    });

    // A sync pull hands over the design's params alone, possibly stored before
    // newer fields existed; the support is sized from all of these.
    it('refreshes everything that sizes the support, from params of any age', () => {
      upsertRegistryEntry({ ...makeRef('d1'), socketless: false, fractionalEdgeX: 'end' });
      const { slide: _slide, ...legacy } = {
        ...DEFAULT_BIN_PARAMS,
        width: 1.5,
        depth: 1,
        height: 12,
        fractionalEdgeX: 'start' as const,
        base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' as const },
        slant: SLANT,
      };
      expect(isOk(refreshOne('d1', legacy as BinParams))).toBe(true);
      expect(loadRegistry()[0]).toMatchObject({
        name: 'Test Bin',
        width: 1.5,
        depth: 1,
        height: 12,
        fractionalEdgeX: 'start',
        socketless: true,
        slant: { config: SLANT },
        updatedAt: makeRef('d1').updatedAt,
      });
    });

    it('keeps the usable part of a stored record and drops the rest', () => {
      localStorage.setItem(
        'gridfinity-custom-bins-v1',
        JSON.stringify([
          { ...makeRef('d1'), slant: { config: { angleDeg: 80, side: 'left' }, extraWallMm: -2 } },
          { ...makeRef('d2'), slant: { config: 'tilted', blocked: 'yes' } },
        ])
      );
      const [first, second] = loadRegistry();
      expect(first?.slant).toEqual({ config: { angleDeg: 60, side: 'left' } });
      expect(second?.slant).toBeUndefined();
    });
  });
});
