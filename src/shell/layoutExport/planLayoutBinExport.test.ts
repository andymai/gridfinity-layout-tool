import { describe, it, expect } from 'vitest';
import { binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, StoredBaseplateParams } from '@/core/types';
import { createTestBin } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { SavedDesign, BinParams } from '@/features/bin-designer';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { countBinExports } from '@/shared/utils/placedBinExport';
import type { PlacementLayout } from '@/shared/utils/placedBinExport';
import { planLayoutBinExport } from './planLayoutBinExport';
import type { LoadedDesign } from './planLayoutBinExport';

const LAYOUT: PlacementLayout = {
  drawer: { width: gridUnits(5), depth: gridUnits(4) },
  gridUnitMm: mm(42),
  heightUnitMm: mm(7),
};

function baseplate(overrides: Partial<StoredBaseplateParams> = {}): StoredBaseplateParams {
  return {
    magnetHoles: false,
    magnetDiameter: mm(6),
    magnetDepth: mm(2),
    paddingLeft: mm(0),
    paddingRight: mm(0),
    paddingFront: mm(0),
    paddingBack: mm(0),
    ...overrides,
  };
}

function design(id: string, name: string, params: Partial<BinParams> = {}): SavedDesign {
  return {
    id: designId(id),
    name,
    params: { ...DEFAULT_BIN_PARAMS, ...params },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    exportFileNameConfig: null,
  };
}

/** A design carrying one visible, resolvable mesh imprint cutout. */
function imprintParams(): Partial<BinParams> {
  return {
    cutouts: [
      {
        id: 'c1',
        shape: 'mesh',
        meshId: 'a1',
        x: 10,
        y: 10,
        width: 10,
        depth: 10,
        cutDepth: 5,
        rotation: 0,
        cornerRadius: 0,
        label: '',
        groupId: null,
      },
    ],
    meshAssets: {
      a1: {
        name: 'spanner',
        data: 'x',
        triangleCount: 12,
        sizeMm: { x: 10, y: 10, z: 5 },
        outlines: [],
      },
    },
  };
}

function linkedBin(idStr: string, overrides: Partial<Bin> = {}): Bin {
  return createTestBin({ linkedDesignId: designId(idStr), ...overrides });
}

const CONFIG = { style: 'descriptive', customName: '', format: 'stl' } as const;
/** Large enough that nothing in these cases splits; split cases set their own. */
const PRINT_BED = { widthMm: 256, depthMm: 256 };

describe('planLayoutBinExport', () => {
  it('dedupes by design and counts quantity per design', () => {
    const bins: Bin[] = [
      linkedBin('d1', { id: createTestBin({}).id }),
      { ...linkedBin('d1'), id: createTestBin({ x: gridUnits(1) }).id, x: gridUnits(1) },
      { ...linkedBin('d2'), id: createTestBin({ x: gridUnits(2) }).id, x: gridUnits(2) },
    ];
    const loaded: LoadedDesign[] = [
      { id: designId('d1'), design: design('d1', 'Box', { width: 1, depth: 1, height: 6 }) },
      { id: designId('d2'), design: design('d2', 'Tray', { width: 2, depth: 2, height: 3 }) },
    ];

    const plan = planLayoutBinExport({
      bins,
      loaded,
      format: 'stl',
      fileNameConfig: CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
      layout: LAYOUT,
      printBed: PRINT_BED,
    });

    expect(plan.exportable).toHaveLength(2);
    expect(plan.manifestBins.find((b) => b.designName === 'Box')?.quantity).toBe(2);
    expect(plan.manifestBins.find((b) => b.designName === 'Tray')?.quantity).toBe(1);
  });

  it('puts the count in the name of a file printed more than once', () => {
    const at = (x: number): Bin => ({
      ...linkedBin('d1'),
      id: createTestBin({ x: gridUnits(x) }).id,
      x: gridUnits(x),
    });
    const plan = planLayoutBinExport({
      bins: [at(0), at(1), at(2), at(3), { ...linkedBin('d2'), x: gridUnits(4) }],
      loaded: [
        { id: designId('d1'), design: design('d1', 'tray', { width: 2, depth: 1, height: 3 }) },
        { id: designId('d2'), design: design('d2', 'Box', { width: 1, depth: 1, height: 6 }) },
      ],
      format: 'stl',
      fileNameConfig: CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
      layout: LAYOUT,
      printBed: PRINT_BED,
    });

    expect(plan.exportable.map((e) => e.path).sort()).toEqual([
      'bins/Box_1x1x6.stl',
      'bins/tray_2x1x3 x4.stl',
    ]);
    expect(plan.manifestBins.map((b) => b.path).sort()).toEqual([
      'bins/Box_1x1x6.stl',
      'bins/tray_2x1x3 x4.stl',
    ]);
  });

  it("plans each design at the layout's units, not at those it was saved with", () => {
    const plan = planLayoutBinExport({
      bins: [linkedBin('d1')],
      loaded: [
        { id: designId('d1'), design: design('d1', 'Wide', { width: 6, depth: 4, height: 4 }) },
      ],
      format: 'stl',
      fileNameConfig: CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
      layout: { ...LAYOUT, gridUnitMm: mm(60), gridUnitMmY: mm(50), heightUnitMm: mm(10) },
      printBed: PRINT_BED,
    });
    expect(plan.exportable[0].params).toMatchObject({
      gridUnitMm: 60,
      gridUnitMmY: 50,
      heightUnitMm: 10,
    });
    // 6 × 60 mm is too wide for the bed, and 6 × 42 mm is not.
    expect(plan.exportable[0].split?.totalPieceCount).toBe(2);
  });

  it('buckets unlinked, non-bin, and missing designs as skipped', () => {
    const bins: Bin[] = [
      linkedBin('d1'),
      createTestBin({ id: createTestBin({ x: gridUnits(9) }).id, x: gridUnits(9) }), // unlinked
    ];
    const loaded: LoadedDesign[] = [
      { id: designId('d1'), design: design('d1', 'Box') },
      { id: designId('d2'), design: { ...design('d2', 'Rack'), params: undefined } }, // non-bin
      { id: designId('d3'), design: null }, // missing
    ];

    const plan = planLayoutBinExport({
      bins,
      loaded,
      format: 'stl',
      fileNameConfig: CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
      layout: LAYOUT,
      printBed: PRINT_BED,
    });

    expect(plan.skipped.unlinkedBins).toBe(1);
    expect(plan.skipped.nonBinDesigns).toBe(1);
    expect(plan.skipped.missingDesigns).toBe(1);
    expect(plan.exportable).toHaveLength(1);
  });

  it('dedupes colliding file names so no bin overwrites another', () => {
    const bins: Bin[] = [linkedBin('d1'), { ...linkedBin('d2'), x: gridUnits(1) }];
    // Two distinct designs, identical dims + name → same generated name.
    const loaded: LoadedDesign[] = [
      { id: designId('d1'), design: design('d1', 'Box', { width: 1, depth: 1, height: 6 }) },
      { id: designId('d2'), design: design('d2', 'Box', { width: 1, depth: 1, height: 6 }) },
    ];

    const plan = planLayoutBinExport({
      bins,
      loaded,
      format: 'stl',
      fileNameConfig: CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
      layout: LAYOUT,
      printBed: PRINT_BED,
    });
    const paths = plan.exportable.map((e) => e.path);
    expect(new Set(paths).size).toBe(2);
  });

  it('flags designs with removable dividers as companions', () => {
    const bins: Bin[] = [linkedBin('d1')];
    const loaded: LoadedDesign[] = [
      { id: designId('d1'), design: design('d1', 'Slotted', { style: 'slotted' }) },
    ];
    const plan = planLayoutBinExport({
      bins,
      loaded,
      format: 'stl',
      fileNameConfig: CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
      layout: LAYOUT,
      printBed: PRINT_BED,
    });
    expect(plan.exportable[0].companions).toContain('dividers');
    expect(plan.manifestBins[0].companions).toContain('dividers');
  });

  it('marks plain designs as having no companions', () => {
    const bins: Bin[] = [linkedBin('d1')];
    const loaded: LoadedDesign[] = [{ id: designId('d1'), design: design('d1', 'Box') }];
    const plan = planLayoutBinExport({
      bins,
      loaded,
      format: 'stl',
      fileNameConfig: CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
      layout: LAYOUT,
      printBed: PRINT_BED,
    });
    expect(plan.exportable[0].companions).toEqual([]);
  });

  it('sums totals as per-bin estimate × quantity', () => {
    const bins: Bin[] = [linkedBin('d1'), { ...linkedBin('d1'), x: gridUnits(1) }];
    const loaded: LoadedDesign[] = [
      { id: designId('d1'), design: design('d1', 'Box', { width: 1, depth: 1, height: 6 }) },
    ];
    const plan = planLayoutBinExport({
      bins,
      loaded,
      format: 'stl',
      fileNameConfig: CONFIG,
      printSettings: DEFAULT_PRINT_SETTINGS,
      layout: LAYOUT,
      printBed: PRINT_BED,
    });
    const per = plan.manifestBins[0];
    expect(plan.totals.filamentGrams).toBeCloseTo(per.filamentGrams * 2, 5);
  });

  describe('on a non-square grid', () => {
    const planOn = (gridX: number, gridY: number, params: Partial<BinParams>, bins: Bin[]) =>
      planLayoutBinExport({
        bins,
        loaded: [{ id: designId('d1'), design: design('d1', 'Long', { width: 2, ...params }) }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: { ...LAYOUT, gridUnitMm: mm(gridX), gridUnitMmY: mm(gridY) },
        printBed: PRINT_BED,
      });
    const asDesigned = linkedBin('d1', { width: gridUnits(2), depth: gridUnits(1) });
    const turned = linkedBin('d1', {
      x: gridUnits(3),
      width: gridUnits(1),
      depth: gridUnits(2),
    });

    it('says which positions the file of a turned bin is for', () => {
      const plan = planOn(60, 50, { depth: 1 }, [asDesigned, turned]);
      const [plain, other] = plan.manifestBins;
      expect(plain.atPositions).toBeUndefined();
      expect(other.path).toContain('_pos3-0');
      expect(other).toMatchObject({ atPositions: [{ x: 3, y: 0 }], placeFits: ['turned'] });
      expect(planOn(50, 50, { depth: 1 }, [asDesigned, turned]).manifestBins).toHaveLength(1);
    });

    it('skips a bin whose compartments the grid makes too small, and says where it stands', () => {
      const four = {
        depth: 1,
        compartments: {
          ...DEFAULT_BIN_PARAMS.compartments,
          cols: 4,
          rows: 1,
          cells: [0, 1, 2, 3],
        },
      };
      const plan = planOn(42, 8, four, [asDesigned, turned]);
      expect(plan.exportable.map((e) => e.params.gridUnitMm)).toEqual([42]);
      expect(plan.skipped.unbuildable).toEqual([
        { designName: 'Long', problem: 'compartments', positions: [{ x: 3, y: 0 }] },
      ]);
      expect([...plan.unbuildableBins]).toEqual([turned]);
    });
  });

  describe('extend into drawer margin', () => {
    const box = () => design('d1', 'Box', { width: 1, depth: 1, height: 6 });
    const unitBin = (x: number, y: number): Bin =>
      linkedBin('d1', {
        x: gridUnits(x),
        y: gridUnits(y),
        width: gridUnits(1),
        depth: gridUnits(1),
      });
    const extendedUnitBin = (x: number, y: number): Bin => ({
      ...unitBin(x, y),
      extendToMargin: true,
    });

    it('splits an extended bin into its own group with a position-suffixed name and overhang', () => {
      const bins: Bin[] = [
        extendedUnitBin(0, 0), // abuts left → extends
        unitBin(0, 2), // plain sibling
      ];
      const plan = planLayoutBinExport({
        bins,
        loaded: [{ id: designId('d1'), design: box() }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: { ...LAYOUT, baseplateParams: baseplate({ paddingLeft: mm(3) }) },
        printBed: PRINT_BED,
      });

      expect(plan.exportable).toHaveLength(2);
      const ext = plan.exportable.find((e) => e.path.includes('_pos'));
      const plain = plan.exportable.find((e) => !e.path.includes('_pos'));
      expect(ext?.path).toContain('_pos0-0');
      expect(plain).toBeDefined();
      expect(ext?.params.overhang).toEqual({
        enabled: true,
        left: 3,
        right: 0,
        front: 0,
        back: 0,
        feet: false,
      });
    });

    // Identical extended bins share one mesh, so one file covers several spots.
    // The manifest has to carry all of them, sorted, or it misreports placement.
    it('records every position of a shared extended variant, sorted', () => {
      const bins: Bin[] = [extendedUnitBin(0, 2), extendedUnitBin(0, 0), extendedUnitBin(0, 1)];
      const plan = planLayoutBinExport({
        bins,
        loaded: [{ id: designId('d1'), design: box() }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: { ...LAYOUT, baseplateParams: baseplate({ paddingLeft: mm(3) }) },
        printBed: PRINT_BED,
      });

      expect(plan.manifestBins).toHaveLength(1);
      expect(plan.manifestBins[0].quantity).toBe(3);
      expect(plan.manifestBins[0].atPositions).toEqual([
        { x: 0, y: 0 },
        { x: 0, y: 1 },
        { x: 0, y: 2 },
      ]);
      // Name anchors on the sorted first position, not the encounter order.
      expect(plan.manifestBins[0].path).toContain('_pos0-0');
    });

    it('leaves atPositions off a plain (non-extended) entry', () => {
      const plan = planLayoutBinExport({
        bins: [unitBin(1, 1)],
        loaded: [{ id: designId('d1'), design: box() }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: { ...LAYOUT, baseplateParams: baseplate({ paddingLeft: mm(3) }) },
        printBed: PRINT_BED,
      });
      expect(plan.manifestBins[0].atPositions).toBeUndefined();
    });

    it('dedupes two identically-extended bins into one group', () => {
      const bins: Bin[] = [extendedUnitBin(0, 0), extendedUnitBin(0, 1)];
      const plan = planLayoutBinExport({
        bins,
        loaded: [{ id: designId('d1'), design: box() }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: { ...LAYOUT, baseplateParams: baseplate({ paddingLeft: mm(3) }) },
        printBed: PRINT_BED,
      });
      expect(plan.exportable).toHaveLength(1);
      expect(plan.manifestBins[0].quantity).toBe(2);
    });

    it('leaves an opted-in bin dormant when it abuts no padded edge', () => {
      const bins: Bin[] = [
        extendedUnitBin(1, 1), // interior
        unitBin(2, 1),
      ];
      const plan = planLayoutBinExport({
        bins,
        loaded: [{ id: designId('d1'), design: box() }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        // padding only on an edge this bin doesn't touch
        layout: { ...LAYOUT, baseplateParams: baseplate({ paddingBack: mm(3) }) },
        printBed: PRINT_BED,
      });
      expect(plan.exportable).toHaveLength(1);
      expect(plan.exportable[0].path).not.toContain('_extended');
    });

    it('is inert without a baseplate', () => {
      const bins: Bin[] = [extendedUnitBin(0, 0)];
      const plan = planLayoutBinExport({
        bins,
        loaded: [{ id: designId('d1'), design: box() }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });
      expect(plan.exportable[0].path).not.toContain('_extended');
    });
  });

  describe('imported-mesh designs', () => {
    function meshDesign(id: string, name: string, volumeMm3?: number): SavedDesign {
      return {
        id: designId(id),
        name,
        kind: 'importedMesh',
        envelope: {
          width: 2,
          depth: 1,
          gridUnitMm: 42,
          heightUnitMm: 7,
          attachment: {
            magnetHoles: false,
            magnetDiameter: 6.5,
            magnetDepth: 2.4,
            screwHoles: false,
            screwDiameter: 3,
          },
          featureColors: DEFAULT_BIN_PARAMS.featureColors,
        },
        structure: {
          kind: 'importedMesh',
          heightUnits: 3,
          asset: {
            name,
            data: 'AAAA',
            triangleCount: 12,
            sizeMm: { x: 83.5, y: 41.5, z: 21 },
            outlines: [],
          },
          ...(volumeMm3 !== undefined ? { volumeMm3 } : {}),
        },
        thumbnail: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        exportFileNameConfig: null,
      };
    }

    it('exports a mesh design with quantity grouping and a manifest entry', () => {
      const bins: Bin[] = [
        linkedBin('m1'),
        { ...linkedBin('m1'), id: createTestBin({ x: gridUnits(3) }).id, x: gridUnits(3) },
      ];
      const loaded: LoadedDesign[] = [{ id: designId('m1'), design: meshDesign('m1', 'widget') }];

      const plan = planLayoutBinExport({
        bins,
        loaded,
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

      expect(plan.skipped.nonBinDesigns).toBe(0);
      expect(plan.meshExportable).toHaveLength(1);
      expect(plan.meshExportable[0].path).toBe('bins/widget x2.stl');
      expect(plan.meshExportable[0].quantity).toBe(2);
      const entry = plan.manifestBins.find((b) => b.designName === 'widget');
      expect(entry?.widthUnits).toBe(2);
      expect(entry?.heightUnits).toBe(3);
      expect(entry?.quantity).toBe(2);
      expect(plan.totals.filamentGrams).toBeGreaterThan(0);
    });

    it('uses the measured volume for the estimate when present', () => {
      const bins: Bin[] = [linkedBin('m1')];
      const withVolume = planLayoutBinExport({
        bins,
        loaded: [{ id: designId('m1'), design: meshDesign('m1', 'widget', 10_000) }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: { ...DEFAULT_PRINT_SETTINGS, infillPercent: 100 },
        layout: LAYOUT,
        printBed: PRINT_BED,
      });
      // 10 cm³ of PLA ≈ 12.4 g — clearly distinct from the standard-bin model.
      const entry = withVolume.manifestBins[0];
      expect(entry.filamentGrams).toBeCloseTo(12.4, 0);
    });

    it('dedupes a mesh name against a parametric design with the same stem', () => {
      const bins: Bin[] = [
        linkedBin('d1'),
        { ...linkedBin('m1'), id: createTestBin({ x: gridUnits(3) }).id, x: gridUnits(3) },
      ];
      const loaded: LoadedDesign[] = [
        { id: designId('d1'), design: design('d1', 'widget') },
        { id: designId('m1'), design: meshDesign('m1', 'widget') },
      ];
      const plan = planLayoutBinExport({
        bins,
        loaded,
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });
      const allPaths = [...plan.exportable.map((e) => e.path), plan.meshExportable[0].path];
      expect(new Set(allPaths).size).toBe(allPaths.length);
    });

    it('skips mesh designs under STEP with a dedicated tally', () => {
      const bins: Bin[] = [linkedBin('m1')];
      const plan = planLayoutBinExport({
        bins,
        loaded: [{ id: designId('m1'), design: meshDesign('m1', 'widget') }],
        format: 'step',
        fileNameConfig: { ...CONFIG, format: 'step' },
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });
      expect(plan.meshExportable).toHaveLength(0);
      expect(plan.skipped.meshDesignsStepSkipped).toBe(1);
      expect(plan.manifestBins).toHaveLength(0);
    });

    it('skips a bin design carrying a mesh imprint under STEP, keeping the rest', () => {
      const imprint = design('i1', 'Shadow board', imprintParams());
      const plan = planLayoutBinExport({
        bins: [linkedBin('i1'), { ...linkedBin('d1'), x: gridUnits(2) }],
        loaded: [
          { id: designId('i1'), design: imprint },
          { id: designId('d1'), design: design('d1', 'Box') },
        ],
        format: 'step',
        fileNameConfig: { ...CONFIG, format: 'step' },
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });
      // The imprint pocket is cut after tessellation, so `binExporter` throws
      // on STEP — and one throw used to abort the whole ZIP. The plain
      // bin beside it must still come out.
      expect(plan.skipped.imprintDesignsStepSkipped).toBe(1);
      expect(plan.manifestBins.map((b) => b.designName)).toEqual(['Box']);
    });

    it('exports that same imprint design under STL', () => {
      const imprint = design('i1', 'Shadow board', imprintParams());
      const plan = planLayoutBinExport({
        bins: [linkedBin('i1')],
        loaded: [{ id: designId('i1'), design: imprint }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });
      expect(plan.skipped.imprintDesignsStepSkipped).toBe(0);
      expect(plan.exportable).toHaveLength(1);
    });

    it('still tallies tool racks (non-mesh paramsless designs) as nonBinDesigns', () => {
      const bins: Bin[] = [linkedBin('r1')];
      const rack: SavedDesign = { ...design('r1', 'Rack'), params: undefined, kind: 'toolRack' };
      const plan = planLayoutBinExport({
        bins,
        loaded: [{ id: designId('r1'), design: rack }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });
      expect(plan.skipped.nonBinDesigns).toBe(1);
      expect(plan.meshExportable).toHaveLength(0);
    });
  });

  describe('assembly designs', () => {
    function assemblyDesign(id: string, name: string): SavedDesign {
      return {
        id: designId(id),
        name,
        kind: 'assembly',
        envelope: {
          width: 2,
          depth: 2,
          gridUnitMm: 42,
          heightUnitMm: 7,
          attachment: {
            magnetHoles: false,
            magnetDiameter: 6.5,
            magnetDepth: 2.4,
            screwHoles: false,
            screwDiameter: 3,
          },
          featureColors: DEFAULT_BIN_PARAMS.featureColors,
        },
        structure: {
          kind: 'assembly',
          schemaVersion: 1,
          base: { floorThickness: 2 },
          mirrorAxis: 'x',
          parts: [
            {
              id: 'p1',
              type: 'post',
              params: { diameter: 8, height: 40 },
              transform: { x: 42, y: 42, seatZ: 0, rotZDeg: 0 },
              children: [],
            },
          ],
        } as unknown as SavedDesign['structure'],
        thumbnail: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        exportFileNameConfig: null,
      };
    }

    function planFor(format: 'stl' | 'step') {
      const bins: Bin[] = [
        linkedBin('a1'),
        { ...linkedBin('a1'), id: createTestBin({ x: gridUnits(3) }).id, x: gridUnits(3) },
      ];
      const loaded: LoadedDesign[] = [
        { id: designId('a1'), design: assemblyDesign('a1', 'pliers rack') },
      ];
      return planLayoutBinExport({
        bins,
        loaded,
        format,
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });
    }

    it('exports an assembly with quantity grouping and a manifest entry', () => {
      const plan = planFor('stl');
      expect(plan.skipped.nonBinDesigns).toBe(0);
      expect(plan.itemExportable).toHaveLength(1);
      expect(plan.itemExportable[0].path).toBe('bins/workshop_2x2 x2.stl');
      expect(plan.itemExportable[0].quantity).toBe(2);
      expect(plan.itemExportable[0].item.structure.kind).toBe('assembly');
      const entry = plan.manifestBins.find((b) => b.designName === 'pliers rack');
      // 40mm post + socket + 2mm floor, in 7mm units.
      expect(entry?.heightUnits).toBe(7);
      expect(entry?.quantity).toBe(2);
      expect(plan.totals.filamentGrams).toBeGreaterThan(0);
    });

    it('keeps assemblies under STEP — the item path carries exact BREP', () => {
      const plan = planFor('step');
      expect(plan.itemExportable).toHaveLength(1);
      expect(plan.itemExportable[0].path).toBe('bins/workshop_2x2 x2.step');
    });
  });

  describe('half-turned bins', () => {
    const overhang = { left: 5, right: 0, front: 0, back: 0, enabled: true };
    const plan = (bins: Bin[]) =>
      planLayoutBinExport({
        bins,
        loaded: [{ id: designId('d1'), design: design('d1', 'Tray', { width: 2, depth: 2 }) }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

    it('shares one file with a bin standing the other way when nothing differs', () => {
      const result = plan([
        linkedBin('d1'),
        { ...linkedBin('d1'), id: binId('b2'), x: gridUnits(3), halfTurned: true },
      ]);
      expect(result.exportable).toHaveLength(1);
      expect(result.manifestBins[0].quantity).toBe(2);
    });

    it('builds a placed overhang on the side of the design that faces it', () => {
      const result = plan([linkedBin('d1', { overhang, halfTurned: true })]);
      expect(result.exportable[0].params.overhang).toMatchObject({ left: 0, right: 5 });
    });

    it('exports apart two bins whose overhangs land on different sides of the design', () => {
      const result = plan([
        linkedBin('d1', { overhang }),
        { ...linkedBin('d1', { overhang, halfTurned: true }), id: binId('b2'), x: gridUnits(3) },
      ]);
      expect(result.exportable).toHaveLength(2);
    });
  });

  describe('oversized bins (#3074)', () => {
    // 256mm bed at the stock 42mm pitch fits 6 units per axis.
    const bigBin = (w: number, d: number): LoadedDesign => ({
      id: designId('big'),
      design: design('big', 'Long', { width: w, depth: d, height: 3 }),
    });

    it('plans cut planes for a bin wider than the print bed', () => {
      const plan = planLayoutBinExport({
        bins: [linkedBin('big')],
        loaded: [bigBin(11, 2)],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

      const split = plan.exportable[0].split;
      expect(split).not.toBeNull();
      expect(split?.totalPieceCount).toBeGreaterThan(1);
      expect(split?.cutPlanesX.length).toBeGreaterThan(0);
      expect(split?.cutPlanesY).toEqual([]);
      expect(plan.manifestBins[0].splitPieces).toBe(split?.totalPieceCount);
    });

    it('charges an overhang against the bed before deciding the fit', () => {
      // 6 units at the 42mm pitch is 252mm — inside a 256mm bed on nominal
      // dimensions, but a 9mm overhang pushes the printed part past the plate.
      // Four deep, so it cannot lie across the diagonal instead.
      const overhung: LoadedDesign = {
        id: designId('big'),
        design: design('big', 'Wide', {
          width: 6,
          depth: 4,
          height: 3,
          overhang: { left: 9, right: 0, front: 0, back: 0, feet: false },
        }),
      };
      const plan = planLayoutBinExport({
        bins: [linkedBin('big')],
        loaded: [overhung],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

      expect(plan.exportable[0].split).not.toBeNull();
    });

    it('leaves the same bin whole without the overhang', () => {
      const plan = planLayoutBinExport({
        bins: [linkedBin('big')],
        loaded: [bigBin(6, 4)],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

      expect(plan.exportable[0].split).toBeNull();
    });

    it('exports a bin whole when its design turns splitting off, and says why', () => {
      const plan = planLayoutBinExport({
        bins: [linkedBin('big')],
        loaded: [
          {
            id: designId('big'),
            design: design('big', 'Long', { width: 11, depth: 2, height: 3, splitToFitBed: false }),
          },
        ],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

      expect(plan.exportable[0].split).toBeNull();
      expect(plan.manifestBins[0].splitPieces).toBeUndefined();
      expect(plan.manifestBins[0].keptWhole).toBe(true);
    });

    // A placed bin's overhang can push a design that fits in the designer past
    // the bed, so the switch has to reach the layout's own fitted params.
    it('keeps a bin whole that only its drawer margin pushes past the bed', () => {
      const plan = planLayoutBinExport({
        bins: [
          linkedBin('big', { width: gridUnits(6), depth: gridUnits(4), extendToMargin: true }),
        ],
        loaded: [
          {
            id: designId('big'),
            design: design('big', 'Wide', { width: 6, depth: 4, height: 3, splitToFitBed: false }),
          },
        ],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: {
          ...LAYOUT,
          drawer: { width: gridUnits(6), depth: gridUnits(4) },
          baseplateParams: baseplate({ paddingLeft: mm(9) }),
        },
        printBed: PRINT_BED,
      });

      expect(plan.exportable[0].split).toBeNull();
      expect(plan.manifestBins[0].keptWhole).toBe(true);
    });

    it('leaves a bin that fits unsplit', () => {
      const plan = planLayoutBinExport({
        bins: [linkedBin('big')],
        loaded: [bigBin(2, 2)],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

      expect(plan.exportable[0].split).toBeNull();
      expect(plan.manifestBins[0].splitPieces).toBeUndefined();
      expect(plan.manifestBins[0].keptWhole).toBeUndefined();
    });

    it('leaves a bin whole that fits the bed lying diagonally', () => {
      const plan = planLayoutBinExport({
        bins: [linkedBin('big')],
        loaded: [bigBin(1.5, 7)],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

      expect(plan.exportable[0].split).toBeNull();
    });

    it('splits under STEP too — each piece ships as its own exact BREP solid (#3501)', () => {
      const plan = planLayoutBinExport({
        bins: [linkedBin('big')],
        loaded: [bigBin(11, 2)],
        format: 'step',
        fileNameConfig: { ...CONFIG, format: 'step' },
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

      expect(plan.exportable[0].split).not.toBeNull();
      expect(plan.manifestBins[0].splitPieces).toBeGreaterThan(1);
    });

    it('splits on the depth axis against a non-square bed', () => {
      const plan = planLayoutBinExport({
        bins: [linkedBin('big')],
        loaded: [bigBin(2, 8)],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: { widthMm: 256, depthMm: 128 },
      });

      const split = plan.exportable[0].split;
      expect(split?.cutPlanesX).toEqual([]);
      expect(split?.cutPlanesY.length).toBeGreaterThan(0);
    });
  });

  describe('detachable feet', () => {
    const planFor = (params: Partial<BinParams>) =>
      planLayoutBinExport({
        bins: [linkedBin('d1')],
        loaded: [{ id: designId('d1'), design: design('d1', 'Box', params) }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

    it('counts the feet as a companion part', () => {
      // The simple path exports ONE body through `exportBin`. A feet bin routed
      // there ships without its feet, and nothing downstream notices: the ZIP
      // is well-formed and the bin is simply unusable.
      const plan = planFor({ base: { ...DEFAULT_BIN_PARAMS.base, feet: 'detachable' } });
      expect(plan.exportable[0]?.companions).toContain('feet');
    });

    it('leaves an ordinary bin simple', () => {
      expect(planFor({}).exportable[0]?.companions).not.toContain('feet');
    });
  });

  describe('slide tray', () => {
    const planFor = (params: Partial<BinParams>) =>
      planLayoutBinExport({
        bins: [linkedBin('d1')],
        loaded: [{ id: designId('d1'), design: design('d1', 'Box', params) }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

    it('counts the tray as a companion part when it is the only one', () => {
      // A bin with no companion takes the body-only path, which has no tray.
      const plan = planFor({
        width: 3,
        height: 6,
        slide: { ...DEFAULT_BIN_PARAMS.slide, enabled: true },
      });
      expect(plan.exportable[0]?.companions).toEqual(['slide-tray']);
      expect(plan.manifestBins[0]?.companions).toEqual(['slide-tray']);
    });

    it('leaves an ordinary bin simple', () => {
      expect(planFor({}).exportable[0]?.companions).toEqual([]);
    });
  });

  describe('placed slant', () => {
    const designSlant = { angleDeg: 40, side: 'back' as const };
    const plan = (bins: Bin[]) =>
      planLayoutBinExport({
        bins,
        loaded: [
          {
            id: designId('d1'),
            design: design('d1', 'Pens', { width: 1, depth: 2, height: 6, slant: designSlant }),
          },
        ],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

    it('builds a placed slant facing the drawer on a half-turned design', () => {
      const result = plan([
        linkedBin('d1', {
          width: gridUnits(1),
          depth: gridUnits(2),
          height: heightUnits(6),
          halfTurned: true,
          slant: { angleDeg: 40, side: 'left' },
        }),
      ]);
      expect(result.exportable[0].params.slant?.side).toBe('right');
    });

    it('exports the last bin of a row apart, with its end support and no lip', () => {
      const result = plan([
        linkedBin('d1'),
        {
          ...linkedBin('d1'),
          id: createTestBin({ x: gridUnits(1) }).id,
          x: gridUnits(1),
          slant: { ...designSlant, endSupport: true },
        },
      ]);
      expect(result.exportable).toHaveLength(2);
      const last = result.exportable.find((g) => g.params.slant?.endSupport === true);
      expect(last?.companions).toContain('slant-support');
      expect(last?.params.base.stackingLip).toBe(false);
      const rest = result.exportable.find((g) => g.params.slant?.endSupport !== true);
      expect(rest?.params.slant).toEqual(designSlant);
      expect(rest?.companions).not.toContain('slant-support');
      expect(last?.path).toContain('_pos1-0');
      expect(rest?.path).not.toContain('_pos');
      expect(result.manifestBins.find((b) => b.path === last?.path)).toMatchObject({
        atPositions: [{ x: 1, y: 0 }],
        placeFits: ['slanted'],
      });
    });

    it('keeps the design slant for a bin with none of its own', () => {
      expect(plan([linkedBin('d1')]).exportable[0]?.params.slant).toEqual(designSlant);
    });

    // The 1x2 design stands turned a quarter counterclockwise in a 2x1 footprint,
    // so leaning toward the drawer's back is leaning toward the design's right.
    it('turns a placed slant back into the frame of a turned design', () => {
      const turned = {
        ...linkedBin('d1'),
        width: gridUnits(2),
        depth: gridUnits(1),
        slant: { ...designSlant, side: 'back' as const },
      };
      expect(plan([turned]).exportable[0]?.params.slant).toEqual({
        ...designSlant,
        side: 'right',
      });
    });
  });

  describe('layout label as the caption', () => {
    const LABELED: Partial<BinParams> = {
      width: 1,
      depth: 1,
      height: 6,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
    };

    const plan = (bins: Bin[], params: Partial<BinParams> = LABELED) =>
      planLayoutBinExport({
        bins,
        loaded: [{ id: designId('d1'), design: design('d1', 'Box', params) }],
        format: 'stl',
        fileNameConfig: CONFIG,
        printSettings: DEFAULT_PRINT_SETTINGS,
        layout: LAYOUT,
        printBed: PRINT_BED,
      });

    const screwsAndBolts = (): Bin[] => [
      linkedBin('d1', { label: 'Screws' }),
      { ...linkedBin('d1', { label: 'Bolts' }), id: createTestBin({ x: gridUnits(1) }).id },
    ];

    it('exports one file per label when the design caption is blank', () => {
      const result = plan(screwsAndBolts());
      expect(result.exportable).toHaveLength(2);
      const captions = result.exportable.map((e) => e.params.compartments.compartmentTexts?.[0]);
      expect(captions.sort()).toEqual(['Bolts', 'Screws']);
      expect(result.manifestBins.map((b) => b.quantity)).toEqual([1, 1]);
    });

    it('exports one file per label when the floor text follows the bin', () => {
      const surfaceText = { floorText: 'HARDWARE', floorTextFromBin: true } as const;
      const result = plan([...screwsAndBolts(), linkedBin('d1', {})], { surfaceText });
      const files = new Map(
        result.exportable.map((e) => [e.params.surfaceText?.floorText ?? '', e.path])
      );
      expect([...files.keys()].sort()).toEqual(['Bolts', 'HARDWARE', 'Screws']);
      expect(files.get('Bolts')).toContain('(Bolts)');
      expect(files.get('Screws')).toContain('(Screws)');
      expect(files.get('HARDWARE')).not.toContain('(');
      expect(result.manifestBins.map((b) => b.quantity)).toEqual([1, 1, 1]);
    });

    it('plans as many files as countBinExports counts', () => {
      const bins = [
        ...screwsAndBolts(),
        { ...linkedBin('d1', { label: 'Screws' }), id: createTestBin({ x: gridUnits(2) }).id },
      ];
      const params = design('d1', 'Box', LABELED).params ?? null;
      const counted = countBinExports(bins, () => params, LAYOUT);
      expect(counted).toBe(2);
      expect(plan(bins).exportable).toHaveLength(counted);
    });

    it('names each file after the label it prints', () => {
      const paths = plan(screwsAndBolts()).exportable.map((e) => e.path);
      expect(paths.sort()).toEqual([
        'bins/Box_1x1x6_label (Bolts).stl',
        'bins/Box_1x1x6_label (Screws).stl',
      ]);
    });

    it('never names a body the way another variant names a companion part', () => {
      const bins = ['Screws', 'Screws_lid', 'lid', 'feet (2)', ''].map((label, i) => ({
        ...linkedBin('d1', { label }),
        id: createTestBin({ x: gridUnits(i) }).id,
      }));
      const bodies = plan(bins).exportable.map((e) => e.path);
      expect(bodies).toHaveLength(5);
      const parts = ['lid', 'lid-baseplate', 'feet', 'slide-tray', 'knife-rest', 'slant-support'];
      const every = bodies.flatMap((body) => [
        body,
        ...parts.map((part) => body.replace(/\.stl$/, `_${part}.stl`)),
      ]);
      expect(new Set(every).size).toBe(every.length);
    });

    it('groups bins that share a label into one file', () => {
      const bins = [
        linkedBin('d1', { label: 'Screws' }),
        { ...linkedBin('d1', { label: ' Screws ' }), id: createTestBin({ x: gridUnits(1) }).id },
      ];
      const result = plan(bins);
      expect(result.exportable).toHaveLength(1);
      expect(result.manifestBins[0].quantity).toBe(2);
    });

    it('keeps the design caption, and one file, when the design has its own', () => {
      const result = plan(screwsAndBolts(), {
        ...LABELED,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['HARDWARE'] },
      });
      expect(result.exportable).toHaveLength(1);
      expect(result.exportable[0].params.compartments.compartmentTexts).toEqual(['HARDWARE']);
      expect(result.exportable[0].path).toBe('bins/Box_1x1x6_label x2.stl');
      expect(result.manifestBins[0].quantity).toBe(2);
    });

    it('leaves a multi-compartment design untouched', () => {
      const params: Partial<BinParams> = {
        ...LABELED,
        width: 2,
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
      };
      const result = plan(screwsAndBolts(), params);
      expect(result.exportable).toHaveLength(1);
      expect(result.exportable[0].params.compartments.compartmentTexts).toBeUndefined();
      expect(result.manifestBins[0].quantity).toBe(2);
    });

    it('prints the blank caption blank for an unlabeled bin', () => {
      const bins = [
        linkedBin('d1', { label: 'Screws' }),
        { ...linkedBin('d1', { label: '' }), id: createTestBin({ x: gridUnits(1) }).id },
      ];
      const result = plan(bins);
      expect(result.exportable).toHaveLength(2);
      const blank = result.exportable.find(
        (e) => e.params.compartments.compartmentTexts === undefined
      );
      expect(blank?.path).toBe('bins/Box_1x1x6_label.stl');
    });

    it('keeps one body file for a socket design, whose label prints on the plate', () => {
      const result = plan(screwsAndBolts(), {
        ...LABELED,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
      });
      expect(result.exportable).toHaveLength(1);
      expect(result.manifestBins[0].quantity).toBe(2);
    });
  });
});
