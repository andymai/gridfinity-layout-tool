import type { BaseplateScreen } from '@/agent/contract/baseplateScreen';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { isOk, ok } from '@/core/result';
import type { DesignSummary } from '@/core/storage/designStorePort';
import { baseplateDesignId, binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { DrawerOutline } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import { KUMIKO_PATTERN_TYPES, WALL_PATTERN_TYPES } from '@/shared/constants/wallPatterns';
import { resolveOverhang } from '@/shared/utils/overhang';
import {
  DESIGN_READER_LIMITS,
  appDesignsData,
  appReadMyDesignData,
  formatMyDesigns,
  formatReadMyBaseplate,
  formatReadMyDesign,
  myDesignsData,
  readMyBaseplateData,
  readMyDesignData,
} from '@/agent/contract';
import { runDesignReaderTool, summarizeBaseplate, summarizeDesign } from './designs';
import type { DesignReaderSource, OpenDesign } from './designs';
import { DESIGN_SCREEN_LIMITS } from '@/agent/contract/designScreen';
import type { DesignScreen } from '@/agent/contract/designScreen';
import { LOCKED_CONTROLS } from '@/agent/contract/lockedControls';

const summary = (
  id: string,
  name: string,
  updatedAt: string,
  params?: Record<string, unknown>
): DesignSummary => ({
  id: designId(id),
  name,
  createdAt: updatedAt,
  updatedAt,
  ...(params === undefined ? {} : { params }),
  thumbnail: null,
  remixed: false,
  untouched: false,
  versionDates: [],
});

const layout = createTestLayout({
  name: 'Desk drawer',
  drawer: { width: gridUnits(6), depth: gridUnits(4), height: heightUnits(12) },
  bins: [
    createTestBin({ id: binId('a'), linkedDesignId: designId('screws') }),
    createTestBin({ id: binId('b'), x: gridUnits(2), linkedDesignId: designId('screws') }),
    createTestBin({ id: binId('c'), x: gridUnits(4) }),
  ],
});

const saved = [
  summary('screws', 'Screw bin', '2026-11-20T10:00:00.000Z', { width: 1, depth: 1, height: 6 }),
  summary('rack', 'Wrench rack', '2026-11-25T10:00:00.000Z'),
  summary('tray', 'Tray', '2026-11-01T10:00:00.000Z', {
    width: 3,
    depth: 2,
    height: 3,
    meshAssets: [{ id: 'm', data: 'x'.repeat(5000) }],
    slotConfig: { x: { enabled: true, pitch: 20 }, width: 2, depth: 1 },
  }),
];

let loads: string[] = [];
beforeEach(() => {
  loads = [];
});

function source(open: OpenDesign | null): DesignReaderSource {
  return {
    designs: () => Promise.resolve(ok(saved)),
    design: (id) => {
      loads.push(id);
      return Promise.resolve(ok(saved.find((design) => design.id === id) ?? null));
    },
    openDesign: () => open,
    openLayout: () => layout,
    openPlan: () => false,
  };
}

async function read(open: OpenDesign | null, designIdInput?: string) {
  const run = await runDesignReaderTool(
    source(open),
    'read_my_design',
    designIdInput === undefined ? {} : { designId: designIdInput }
  );
  if (!isOk(run)) throw new Error('read failed');
  expect(appReadMyDesignData.safeParse(run.value).success).toBe(true);
  return run.value as ReturnType<typeof appReadMyDesignData.parse>;
}

describe('the design reads', () => {
  it('lists the saved designs, newest first, with the open one and its linked bins', async () => {
    const open: OpenDesign = { id: 'screws', name: 'Screw bin', params: { width: 1 } };
    const run = await runDesignReaderTool(source(open), 'list_my_designs', {});
    if (!isOk(run)) throw new Error('list failed');
    const data = myDesignsData.parse(run.value);
    expect(data.designs.map((design) => design.id)).toEqual(['rack', 'screws', 'tray']);
    expect(data.designs[0]).toMatchObject({ size: null, open: false, linkedBins: 0 });
    expect(data.designs[1]).toMatchObject({
      open: true,
      linkedBins: 2,
      size: { width: 1, depth: 1, height: 6 },
      modified: '2026-11-20',
    });
  });

  it('reads the open design with its edits, and a saved one by id', async () => {
    const open: OpenDesign = { id: 'screws', name: 'Screw bin', params: { width: 2, height: 9 } };
    const current = await read(open);
    expect(current.design).toMatchObject({
      id: 'screws',
      open: true,
      linkedBins: 2,
      modified: '2026-11-20',
      settings: { width: 2, height: 9 },
    });
    expect(loads).toEqual(['screws']);
    const tray = await read(open, 'tray');
    expect(tray.design).toMatchObject({ id: 'tray', open: false, linkedBins: 0 });
    expect(tray.design?.settings).not.toHaveProperty('meshAssets');
    expect(tray.design?.settings.slotConfig).toEqual({ x: { enabled: true, pitch: 20 } });
    expect(await read({ id: null, name: 'Untitled', params: { width: 1 } })).toMatchObject({
      design: { id: null, open: true, linkedBins: 0 },
    });
  });

  it('gives what the designer shows with the open design only, and words it for the model', async () => {
    const screen: DesignScreen = {
      build: 'built',
      failure: null,
      warnings: [
        {
          code: 'thinStrokes',
          minStemMm: 0.32,
          printableStemMm: 0.8,
          fontSizeMm: 3.7,
          atRoom: true,
        },
        {
          code: 'captionDropped',
          scope: 'row',
          index: 1,
          host: 'tab',
          tooShort: true,
          fitsAtDepthMm: 16,
        },
        {
          code: 'captionDropped',
          scope: 'compartment',
          index: 3,
          host: 'plate',
          tooShort: false,
          fitsAtDepthMm: null,
        },
        { code: 'slideTrayMissing', reason: 'Reduce the tray width.' },
      ],
      moreWarnings: 0,
    };
    const open: OpenDesign = { id: 'screws', name: 'Screw bin', params: { width: 2 }, screen };
    const current = await read(open);
    expect(current.design?.screen).toEqual(screen);
    expect((await read(open, 'tray')).design).not.toHaveProperty('screen');

    const text = formatReadMyDesign(current);
    expect(text).toContain('What the bin designer shows now:');
    expect(text).toContain('- The preview shows the current settings.');
    expect(text).toContain(
      '- Thin strokes: the finest caption prints at 3.7 mm with strokes 0.32 mm wide, under the 0.80 mm that the nozzle prints cleanly. The caption fills its host, so a larger size does not fit there.'
    );
    expect(text).toContain(
      `- The label caption in label.rowTexts[1] does not print: the tab is too short for the caption's lines at the smallest text size. The label panel offers "Make tabs 16mm deep", which prints it.`
    );
    expect(text).toContain(
      '- The label caption in compartments.compartmentTexts[3] does not print: the caption is too long for its label plate at the smallest text size.'
    );
    expect(text).toContain(
      '- The bin is built without its sliding tray and the rails for it (slide): "Reduce the tray width."'
    );
  });

  it('says that the panel locks the settings of a variant whose parent is a bin', async () => {
    const screen: DesignScreen = {
      build: 'built',
      failure: null,
      warnings: [],
      moreWarnings: 0,
      locked: [{ control: 'knifeRest.enabled', reason: 'Needs a knife slot.' }],
    };
    const variantOf = async (parent: string) => {
      const open: OpenDesign = { id: 'v', name: 'Variant', params: { width: 2 }, screen };
      const variant = { id: 'v', name: 'Variant', params: { width: 2 }, variantOf: parent };
      const run = await runDesignReaderTool(
        {
          ...source(open),
          design: (id) =>
            Promise.resolve(
              ok(id === 'v' ? variant : (saved.find((design) => design.id === id) ?? null))
            ),
        },
        'read_my_design',
        {}
      );
      if (!isOk(run)) throw new Error('read failed');
      return readMyDesignData.parse(run.value);
    };

    const locked = await variantOf('screws');
    expect(locked.design?.screen?.variantOf).toBe('Screw bin');
    const text = formatReadMyDesign(locked);
    expect(text).toContain(
      `- The panel locks the settings of this design: it is a variant, and its values come from the design "Screw bin". In the panel's Variant section, the reader can claim width, depth, height and wallThickness, and a pocket's width, depth, cutDepth, clearance and chamferWidth, to set them on this design.`
    );
    expect(text).not.toContain('Needs a knife slot.');
    // The panel locks each setting, so the single locks would only spend the read's budget.
    expect(locked.design?.screen).not.toHaveProperty('locked');
    const long = summarizeDesign(
      { id: 'v', name: 'Variant', params: { width: 2 }, screen },
      { open: true, layout: null, variantOf: 'p'.repeat(100) }
    );
    expect(long.screen?.variantOf).toHaveLength(64);
    // A parent that is gone or is not a bin leaves an ordinary design, as the panel has it.
    for (const parent of ['gone', 'rack']) {
      const plain = await variantOf(parent);
      expect(plain.design?.screen).toEqual(screen);
      expect(formatReadMyDesign(plain)).toContain('  - knifeRest.enabled: "Needs a knife slot."');
    }
  });

  it('keeps the largest screen block that the schema takes inside the byte budget', () => {
    const L = DESIGN_SCREEN_LIMITS;
    const screen: DesignScreen = {
      build: 'failed',
      failure: { message: 'm'.repeat(L.MESSAGE), engine: false },
      warnings: Array.from({ length: L.WARNINGS }, (_, index) => ({
        code: 'captionDropped' as const,
        scope: 'compartment' as const,
        index,
        host: 'plate' as const,
        tooShort: false,
        fitsAtDepthMm: 999.99,
      })),
      moreWarnings: 100_000,
      locked: LOCKED_CONTROLS.map((control) => ({ control, reason: 'r'.repeat(L.REASON) })),
    };
    const params = Object.fromEntries(
      Array.from({ length: 80 }, (_, i) => [`s${i}`, 'x'.repeat(DESIGN_READER_LIMITS.STRING)])
    );
    const design = summarizeDesign(
      { id: 'd', name: 'n'.repeat(64), params, screen },
      { open: true, layout: null }
    );
    expect(design.screen).toEqual(screen);
    expect(design.omitted.length).toBeGreaterThan(0);
    const data = { design, missing: null };
    expect(readMyDesignData.safeParse(data).success).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(data)).length).toBeLessThanOrEqual(
      DESIGN_READER_LIMITS.BYTES
    );
  });

  it('says that a failed build failed, and that a running one has no warnings yet', () => {
    const base = { build: 'failed' as const, warnings: [], moreWarnings: 0 };
    const words = (screen: DesignScreen): string =>
      formatReadMyDesign({
        design: summarizeDesign(
          { id: 'd', name: 'D', params: { width: 1 }, screen },
          { open: true, layout: null }
        ),
        missing: null,
      });
    expect(words({ ...base, failure: { message: 'Fuse failed', engine: false } })).toContain(
      '- The build failed with the message "Fuse failed".'
    );
    expect(words({ ...base, failure: { message: 'WASM', engine: true } })).toContain(
      'The 3D engine did not load, so no setting causes it.'
    );
    const bare = words({ ...base, failure: null });
    expect(bare).toContain('- The build failed.');
    expect(bare).not.toContain('The preview shows the current settings.');
    expect(words({ ...base, build: 'building', failure: null })).toContain(
      'A build of the current settings runs, so its warnings are not known yet.'
    );
  });

  describe('a design that is not a parametric bin', () => {
    const envelope = { width: 2, depth: 3, gridUnitMm: 42, heightUnitMm: 7 };
    const imported = {
      kind: 'importedMesh',
      heightUnits: 6,
      asset: { id: 'm1', sizeMm: { x: 83.2, y: 125.1, z: 41.9 }, triangleCount: 900 },
      volumeMm3: 52_340,
      sourceFileName: 'kobo-tray.stl',
    };
    const kobo: OpenDesign = {
      id: 'kobo',
      name: 'E-reader tray',
      kind: 'importedMesh',
      envelope,
      structure: imported,
    };
    const item = {
      kind: 'importedMesh',
      width: 2,
      depth: 3,
      height: 6,
      mesh: { x: 83.2, y: 125.1, z: 41.9 },
      volume: 52.34,
      file: 'kobo-tray.stl',
    };
    const withSaved = (open: OpenDesign | null, extra: DesignSummary[]): DesignReaderSource => ({
      ...source(open),
      designs: () => Promise.resolve(ok([...saved, ...extra])),
      design: (id) => Promise.resolve(ok([...saved, ...extra].find((d) => d.id === id) ?? null)),
    });
    const koboSaved: DesignSummary = {
      ...summary('kobo', 'E-reader tray', '2026-12-19T10:00:00.000Z'),
      kind: 'importedMesh',
      envelope,
      structure: imported,
    };

    it('reads what an open imported bin claims and measures', async () => {
      const data = await read(kobo);
      expect(data).toEqual({ design: null, missing: 'notBin', name: 'E-reader tray', item });
      const text = formatReadMyDesign(data);
      expect(text).toContain('That design is an imported bin (a mesh from an STL file)');
      expect(text).toContain('On the grid it claims 2 x 3 units, 6u tall.');
      expect(text).toContain('Width (units), Depth (units) and Height (units)');
      expect(text).toContain(
        'The mesh measures 83.2 x 125.1 x 41.9 mm (width x depth x height), a solid volume of 52.3 cm³, from the file "kobo-tray.stl".'
      );
    });

    it('reads a saved imported bin by id, and lists it with its claim', async () => {
      const reads = withSaved(null, [koboSaved]);
      const byId = await runDesignReaderTool(reads, 'read_my_design', { designId: 'kobo' });
      if (!isOk(byId)) throw new Error('read failed');
      expect(byId.value).toEqual({ design: null, missing: 'notBin', name: 'E-reader tray', item });
      const listed = await runDesignReaderTool(reads, 'list_my_designs', {});
      if (!isOk(listed)) throw new Error('list failed');
      const data = appDesignsData.parse(listed.value);
      const row = data.designs.find((design) => design.id === 'kobo');
      expect(row).toMatchObject({
        size: null,
        item: { kind: 'importedMesh', width: 2, depth: 3, height: 6 },
      });
      expect(formatMyDesigns(data)).toContain(
        '"E-reader tray" (id "kobo"): an imported bin (a mesh from an STL file), 2 x 3 units, 6u tall, not a parametric bin;'
      );
    });

    it('names a tool rack and its footprint, with no height it does not store', async () => {
      const rack: OpenDesign = {
        id: 'rack',
        name: 'Wrench rack',
        kind: 'toolRack',
        envelope: { ...envelope, width: 1 },
        structure: { kind: 'toolRack', finHeight: 30 },
      };
      const data = await read(rack);
      expect(data.item).toEqual({ kind: 'toolRack', width: 1, depth: 3 });
      expect(formatReadMyDesign(data)).toContain(
        'That design is a tool rack, not a parametric bin, so it has no bin settings to read or change. On the grid it claims 1 x 3 units.'
      );
    });

    it('leaves out what a broken record does not tell, and clips a long file name', async () => {
      const broken: OpenDesign = {
        ...kobo,
        structure: {
          ...imported,
          heightUnits: Number.NaN,
          asset: { sizeMm: { x: 10, y: -1, z: 5 } },
          volumeMm3: 'big',
          sourceFileName: `${'n'.repeat(80)}.stl`,
        },
      };
      expect((await read(broken)).item).toEqual({
        kind: 'importedMesh',
        width: 2,
        depth: 3,
        file: 'n'.repeat(64),
      });
      const huge: OpenDesign = {
        ...kobo,
        structure: {
          ...imported,
          volumeMm3: 2_000_000_000,
          asset: { sizeMm: { x: 2e5, y: 1, z: 1 } },
        },
      };
      expect((await read(huge)).item).toEqual({
        kind: 'importedMesh',
        width: 2,
        depth: 3,
        height: 6,
        file: 'kobo-tray.stl',
      });
      const bare = await read({ id: 'x', name: 'n'.repeat(80), kind: 'importedMesh' });
      expect(bare).toEqual({ design: null, missing: 'notBin', name: 'n'.repeat(64) });
      expect(formatReadMyDesign(bare)).toContain(
        'That design is not a parametric bin (for example a tool rack, an imported model or an assembly), so it has no bin settings to read.'
      );
    });

    it('keeps the plain schemas that the MCP tools declare free of the item', () => {
      expect(
        myDesignsData.shape.designs.element.safeParse({
          id: 'kobo',
          name: 'E-reader tray',
          open: false,
          size: null,
          item: { kind: 'importedMesh', width: 2, depth: 3 },
          linkedBins: 0,
          modified: null,
        }).success
      ).toBe(false);
    });
  });

  it('says why there is no design', async () => {
    expect((await read(null)).missing).toBe('notOpen');
    expect((await read(null, 'gone')).missing).toBe('notFound');
    expect((await read(null, 'rack')).missing).toBe('notBin');
  });

  it('cuts a long list, names it, and leaves out the largest setting past the byte budget', () => {
    const points = Array.from({ length: 300 }, (_, i) => ({ x: i, y: i }));
    const long = summarizeDesign(
      {
        id: 'd',
        name: 'Pockets',
        params: { width: 2, cutouts: [{ id: 'c1', points }], label: { text: 'y'.repeat(900) } },
      },
      { open: true, layout: null }
    );
    expect(long.cut).toEqual([{ path: 'cutouts.0.points', total: 300 }]);
    expect((long.settings.label as { text: string }).text).toHaveLength(
      DESIGN_READER_LIMITS.STRING
    );
    const text = formatReadMyDesign({ design: long, missing: null });
    expect(text).toContain('cutouts.0.points (300 items, the first 48 shown)');
    expect(text).toContain('walls.<side>.width and depth are percentages of the wall');
    expect(text).not.toContain('other lengths in mm');

    const huge = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`k${i}`, 'z'.repeat(390)])
    );
    const fitted = summarizeDesign(
      {
        id: 'd',
        name: 'Big',
        params: { width: 2, cutouts: Array.from({ length: 48 }, () => ({ points })), ...huge },
      },
      { open: true, layout: null }
    );
    expect(fitted.omitted[0]).toBe('cutouts');
    expect(fitted.cut.some((entry) => entry.path.startsWith('cutouts'))).toBe(false);
    expect(fitted.settings.width).toBe(2);
    const bytes = new TextEncoder().encode(
      JSON.stringify({ design: fitted, missing: null })
    ).length;
    expect(bytes).toBeLessThanOrEqual(DESIGN_READER_LIMITS.BYTES);
    expect(readMyDesignData.safeParse({ design: fitted, missing: null }).success).toBe(true);
  });

  it('names each wall pattern, with the Kumiko lattices apart, which the settings JSON shows only in use', () => {
    const design = summarizeDesign(
      { id: 'd', name: 'Plain', params: { width: 2 } },
      { open: true, layout: null }
    );
    const text = formatReadMyDesign({ design, missing: null });
    const line = text.split('\n').find((one) => one.startsWith('wallPattern.pattern is one of'));
    const lists = /^wallPattern\.pattern is one of (.+), or a Kumiko lattice: (.+?)\. /.exec(
      line ?? ''
    );
    if (lists === null) throw new Error(text);
    const kumiko: readonly string[] = KUMIKO_PATTERN_TYPES;
    expect(lists[1].split(', ')).toEqual(WALL_PATTERN_TYPES.filter((one) => !kumiko.includes(one)));
    expect(lists[2].split(', ')).toEqual(kumiko);
    expect(line).toContain('no divider slots and no label slots');
  });

  it('names the overhang unit and the rule that turns it on, as the generator reads them', () => {
    const design = summarizeDesign(
      { id: 'd', name: 'Plain', params: { width: 2 } },
      { open: true, layout: null }
    );
    const text = formatReadMyDesign({ design, missing: null });
    expect(text).toContain(
      'overhang.left, right, front and back are the mm that each wall grows outward'
    );
    expect(text).toContain('on when a side is above 0, unless overhang.enabled is false');

    const sides = { left: 3, right: 0, front: 0, back: 0 };
    expect(resolveOverhang(sides).left).toBe(3);
    expect(resolveOverhang({ ...sides, enabled: false }).left).toBe(0);
  });

  it('keeps a cut path within the contract, however deep the list sits', () => {
    const key = (c: string) => c.repeat(64);
    const params = {
      width: 1,
      [key('a')]: {
        [key('b')]: { [key('c')]: { [key('d')]: Array.from({ length: 49 }, () => 1) } },
      },
    };
    const design = summarizeDesign({ id: 'd', name: 'Deep', params }, { open: true, layout: null });
    expect(design.cut).toHaveLength(1);
    expect(design.cut[0].path.length).toBeLessThanOrEqual(DESIGN_READER_LIMITS.CUT_PATH);
    expect(readMyDesignData.safeParse({ design, missing: null }).success).toBe(true);
  });

  it('reads a plate sized apart from its layout with its own grid and footprint', () => {
    const plate = summarizeBaseplate({
      ...layout,
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        syncWithLayout: false,
        baseplateWidth: gridUnits(4),
        baseplateDepth: gridUnits(3),
        paddingLeft: mm(5),
        paddingRight: mm(5),
      },
    });
    expect(plate.grid).toEqual({ width: 4, depth: 3 });
    expect(plate.plateMm).toEqual({ width: 4 * 42 + 10, depth: 3 * 42 });
    expect(formatReadMyBaseplate({ baseplate: plate })).toContain('Plate footprint: 178 x 126 mm.');
  });

  it('names the connector in use, with the defaults that the generator fills in', () => {
    const read = (params: Partial<typeof DEFAULT_BASEPLATE_PARAMS>): string =>
      formatReadMyBaseplate({
        baseplate: summarizeBaseplate({
          ...layout,
          baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...params },
        }),
      });
    expect(read({ connectorNubs: false })).toContain(
      'Connectors: off (connectorNubs is not true).'
    );
    const plain = read({ connectorNubs: true });
    expect(plain).toContain(
      'Connectors: on, style dovetail (connectorStyle is not set, and dovetail is its default), fit offset 0 mm (connectorFitOffset is not set).'
    );
    expect(plain).toContain('The tongue, key or clip keeps its size.');
    expect(plain).toContain(
      'the gap on each side of this slot is 0.15 mm. It stops at 0 mm at a fit offset of -0.15 mm'
    );
    expect(plain).toContain('so the gap stops at 0 mm at a lower fit offset.');
    expect(plain).not.toContain('as narrow as it gets');
    const key = read({
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
      connectorFitOffset: -0.2,
    });
    expect(key).toContain('Connectors: on, style dovetailKey, fit offset -0.2 mm.');
    expect(key).toContain(
      'the gap on each side of this slot is 0 mm. It stops at 0 mm at a fit offset of -0.075 mm'
    );
    expect(key).toContain(
      'so with a 0.4 mm nozzle setting the slot is as narrow as it gets. With a larger nozzle setting, a lower fit offset can still narrow it.'
    );
  });

  it('reads a snap clip on a stacked plate as off, as the plate prints', () => {
    const stored = {
      ...DEFAULT_BASEPLATE_PARAMS,
      connectorNubs: true,
      connectorStyle: 'snapClip' as const,
      stackPrint: { enabled: true, gapMm: mm(0.2) },
    };
    const plate = summarizeBaseplate({ ...layout, baseplateParams: stored });
    expect(formatReadMyBaseplate({ baseplate: plate })).toContain(
      'Connectors: off while stack printing is on, because snap clips do not stack.'
    );
    expect(buildFullParams(stored, 252, 168, 42, 'end', 'end')).toMatchObject({
      connectorNubs: false,
    });
  });

  it("reads a shaped drawer's plate at the size of its perimeter", () => {
    const outline: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 931, y: 0 },
        { x: 931, y: 327 },
        { x: 672, y: 327 },
        { x: 672, y: 189 },
        { x: 273, y: 189 },
        { x: 273, y: 327 },
        { x: 0, y: 327 },
      ],
      authoring: { kind: 'pen' },
    };
    const plate = summarizeBaseplate({
      ...layout,
      drawer: { width: gridUnits(21), depth: gridUnits(7), height: heightUnits(12), outline },
    });
    expect(plate.plateMm).toEqual({ width: 931, depth: 327 });
  });

  it('reads the baseplate of the open layout, with the defaults when it has none', async () => {
    const run = await runDesignReaderTool(source(null), 'read_my_baseplate', {});
    if (!isOk(run)) throw new Error('read failed');
    const data = readMyBaseplateData.parse(run.value);
    expect(data.baseplate).toMatchObject({
      layout: 'Desk drawer',
      grid: { width: 6, depth: 4 },
      settings: { magnetHoles: DEFAULT_BASEPLATE_PARAMS.magnetHoles },
      cut: [],
    });
    const split = summarizeBaseplate({
      ...layout,
      drawer: { ...layout.drawer, width: gridUnits(60) },
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        splitOverride: {
          cols: Array.from({ length: 60 }, () => gridUnits(1)),
          rows: [gridUnits(4)],
        },
      },
    });
    expect(split.cut).toEqual([{ path: 'splitOverride.cols', total: 60 }]);
    expect(formatReadMyBaseplate({ baseplate: split })).toContain(
      'splitOverride.cols (60 items, the first 48 shown)'
    );
    expect(formatReadMyBaseplate({ baseplate: split })).toContain(
      'baseplateWidth, baseplateDepth and the splitOverride cols and rows are in grid units'
    );
    const none = await runDesignReaderTool(
      { ...source(null), openLayout: () => null },
      'read_my_baseplate',
      {}
    );
    expect(isOk(none) && none.value).toEqual({ baseplate: null });
  });

  it('lists the saved baseplates, the one in use first', async () => {
    const plates = Array.from({ length: 120 }, (_, at) => ({ id: `p${at}`, name: `Plate ${at}` }));
    const open = { ...layout, activeBaseplateId: baseplateDesignId('p119') };
    const run = await runDesignReaderTool(
      { ...source(null), openLayout: () => open, savedBaseplates: () => Promise.resolve(plates) },
      'read_my_baseplate',
      {}
    );
    if (!isOk(run)) throw new Error('read failed');
    const data = readMyBaseplateData.parse(run.value);
    expect(data.saved).toHaveLength(100);
    expect(data.saved?.[0]).toEqual({ id: 'p119', name: 'Plate 119', inUse: true });
    expect(formatReadMyBaseplate(data)).toContain(
      '"Plate 119", id "p119" (the open layout uses it)'
    );
    expect(formatReadMyBaseplate(data)).toContain('and 20 more');
    const wide = plates.map(({ id }) => ({ id, name: '\u0001'.repeat(64) }));
    const cut = await runDesignReaderTool(
      { ...source(null), openLayout: () => open, savedBaseplates: () => Promise.resolve(wide) },
      'read_my_baseplate',
      {}
    );
    if (!isOk(cut)) throw new Error('read failed');
    const short = readMyBaseplateData.parse(cut.value);
    expect(JSON.stringify(short).length).toBeLessThan(16_000);
    expect((short.saved?.length ?? 0) + (short.savedMore ?? 0)).toBe(120);
  });

  it('adds what the baseplate tool shows, only when the source gives it', async () => {
    const screen = {
      build: 'failed' as const,
      proposal: false,
      failure: { message: 'Fuse failed', engine: false, keptPlate: false },
      findings: [{ code: 'paddingIgnored' as const, severity: 'warning' as const }],
    };
    const shown = await runDesignReaderTool(
      { ...source(null), baseplateScreen: () => screen },
      'read_my_baseplate',
      {}
    );
    if (!isOk(shown)) throw new Error('read failed');
    expect(readMyBaseplateData.parse(shown.value).baseplate?.screen).toEqual(screen);
    for (const baseplateScreen of [undefined, () => null]) {
      const plain = await runDesignReaderTool(
        { ...source(null), ...(baseplateScreen ? { baseplateScreen } : {}) },
        'read_my_baseplate',
        {}
      );
      if (!isOk(plain)) throw new Error('read failed');
      expect(readMyBaseplateData.parse(plain.value).baseplate).not.toHaveProperty('screen');
    }
  });

  it('reads the screen with the settings, before the split', async () => {
    const before: BaseplateScreen = {
      build: 'built',
      proposal: false,
      failure: null,
      findings: [],
    };
    let shown = before;
    const run = await runDesignReaderTool(
      {
        ...source(null),
        baseplateScreen: () => shown,
        plateSplit: () => {
          shown = { ...before, build: 'building' as const };
          return Promise.resolve(null);
        },
      },
      'read_my_baseplate',
      {}
    );
    if (!isOk(run)) throw new Error('read failed');
    expect(readMyBaseplateData.parse(run.value).baseplate?.screen).toEqual(before);
  });

  it('adds the split of the source, and reads on without one when it fails', async () => {
    const split = {
      outcome: 'split' as const,
      custom: false,
      pieces: 2,
      columns: 2,
      rows: 1,
      bedLoads: 2,
      sizes: [{ widthUnits: 3, depthUnits: 4, count: 2 }],
      overBed: 0,
      marginRails: 0,
    };
    const withSplit = await runDesignReaderTool(
      { ...source(null), plateSplit: () => Promise.resolve(split) },
      'read_my_baseplate',
      {}
    );
    if (!isOk(withSplit)) throw new Error('read failed');
    expect(readMyBaseplateData.parse(withSplit.value).baseplate?.split).toEqual(split);
    for (const plateSplit of [
      () => Promise.reject(new Error('planner failed')),
      () => {
        throw new Error('planner failed');
      },
      () => Promise.resolve(null),
    ]) {
      const run = await runDesignReaderTool(
        { ...source(null), plateSplit },
        'read_my_baseplate',
        {}
      );
      if (!isOk(run)) throw new Error('read failed');
      const data = readMyBaseplateData.parse(run.value);
      expect(data.baseplate).toMatchObject({ layout: 'Desk drawer' });
      expect(data.baseplate?.split).toBeUndefined();
    }
  });

  it('says that the open layout is an unsaved plan, and what works on it', async () => {
    const run = await runDesignReaderTool(
      { ...source(null), openLayout: () => null, openPlan: () => true },
      'read_my_baseplate',
      {}
    );
    if (!isOk(run)) throw new Error('read failed');
    expect(run.value).toEqual({ baseplate: null, plan: true });
    const text = formatReadMyBaseplate(readMyBaseplateData.parse(run.value));
    expect(text).not.toContain('No layout of the reader is open');
    for (const part of [
      'unsaved plan',
      'read_my_layout',
      'propose_changes',
      'in the Layout tool',
      'Save to My Layouts',
    ]) {
      expect(text).toContain(part);
    }
  });
});
