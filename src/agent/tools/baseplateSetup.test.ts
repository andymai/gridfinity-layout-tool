import { beforeEach, describe, expect, it } from 'vitest';
import { baseplateSetupData, baseplateSetupInput } from '@/agent/contract';
import { createLayoutWithSettings } from '@/core/constants';
import { DEFAULT_SETTINGS } from '@/core/store/settings';
import { splitLayoutBaseplate } from '@/features/baseplate/domain';
import { buildDrawerLinkLayout, parseDrawerLink } from '@/shared/utils/drawerLink';
import type { DesignExportFormat } from '@/shared/plan/designLink';
import { validateImport } from '@/shared/utils/validationImport';
import { expectOk } from '@/test/testUtils';
import type { PrintFileKind } from '../contract/tool';
import { runBaseplateSetup } from './baseplateSetup';

const context = { origin: 'https://example.test' };
const drawer = { width: 414, depth: 318, unit: 'mm' as const };
const run = (input: unknown) => runBaseplateSetup(baseplateSetupInput.parse(input), context);

/** The layout that the app makes from the link of a result, on a new layout of its own. */
function opened(link: string, settings = DEFAULT_SETTINGS) {
  const spec = parseDrawerLink(new URL(link).search);
  if (spec === null) throw new Error('The link holds no drawer.');
  return expectOk(buildDrawerLinkLayout(createLayoutWithSettings(settings), expectOk(spec), 'X'));
}

const piecesOf = (layout: Parameters<typeof splitLayoutBaseplate>[0]) =>
  splitLayoutBaseplate(layout).pieces.map(({ label, widthUnits, depthUnits }) => ({
    label,
    widthUnits,
    depthUnits,
  }));

describe('runBaseplateSetup', () => {
  it('fits the grid to a measured drawer and pads the plate to fill it', async () => {
    const output = await run({ drawer });
    expect(output.isError).toBe(false);
    const data = baseplateSetupData.strict().parse(output.data);
    expect(data).toMatchObject({
      name: 'Baseplate setup',
      grid: { width: 9, depth: 7 },
      drawerMm: { width: 414, depth: 318 },
      plateMm: { width: 414, depth: 318 },
      overDrawerMm: 0,
      bedMm: { width: 256, depth: 256 },
      outcome: 'split',
      changes: [],
    });
    expect(data.settings).toMatchObject({ paddingLeft: 18, paddingRight: 18, paddingFront: 12 });
    expect(data.link).toBe(
      'https://example.test/baseplate?drawer=414x318&name=Baseplate+setup&bed=256x256'
    );
    expect(output.content).toContain('a 9 x 7 unit grid (378 x 294 mm) in a 414 x 318 mm drawer');
    expect(output.content).toContain(data.link);
  });

  it('changes settings, and lists each one that moved', async () => {
    const output = await run({
      name: 'Bench',
      drawer,
      bed: { width: 220, depth: 180, unit: 'mm' },
      set: [
        { path: 'magnetHoles', value: true },
        { path: 'paddingLeft', value: 0 },
        { path: 'paddingRight', value: 36 },
        { path: 'connectorNubs', value: true },
      ],
    });
    const data = baseplateSetupData.strict().parse(output.data);
    expect(data.changes).toEqual([
      { path: 'magnetHoles', from: false, to: true },
      { path: 'paddingLeft', from: 18, to: 0 },
      { path: 'paddingRight', from: 18, to: 36 },
      { path: 'connectorNubs', from: null, to: true },
    ]);
    expect(data.bedMm).toEqual({ width: 220, depth: 180 });
    expect(data.settings).toMatchObject({ magnetHoles: true, paddingRight: 36 });
    expect(output.content).toContain('connectorNubs from not set to true');
  });

  it('gives a link that opens the plate of the answer', async () => {
    const output = await run({
      name: 'Bench',
      drawer,
      bed: { width: 220, depth: 180, unit: 'mm' },
      set: [
        { path: 'magnetHoles', value: true },
        { path: 'paddingRight', value: 36 },
        { path: 'screwHoles', value: { enabled: true, diameter: 4, headStyle: 'countersink' } },
      ],
    });
    const data = baseplateSetupData.strict().parse(output.data);
    const layout = opened(data.link);
    expect(layout.name).toBe('Bench');
    expect(layout.drawer).toMatchObject(data.grid);
    expect([layout.printBedSize, layout.printBedDepth]).toEqual([220, 180]);
    expect(layout.baseplateParams).toMatchObject(data.settings);
    const pieces = splitLayoutBaseplate(layout).pieces.map(({ label, widthUnits, depthUnits }) => ({
      label,
      widthUnits,
      depthUnits,
    }));
    expect(pieces).toEqual(data.pieces);
  });

  it('opens as the answer for a reader with another default pitch and print bed', async () => {
    const own = { ...DEFAULT_SETTINGS, defaultGridUnitMm: 40, defaultPrintBedSize: 180 };
    for (const input of [{ drawer }, { grid: { width: 9, depth: 7 } }]) {
      const data = baseplateSetupData.strict().parse((await run(input)).data);
      const layout = opened(data.link, own);
      expect(layout.gridUnitMm).toBe(42);
      expect(layout.drawer).toMatchObject(data.grid);
      expect(layout.printBedSize).toBe(256);
      expect(layout.baseplateParams).toMatchObject(data.settings);
      expect(piecesOf(layout)).toEqual(data.pieces);
    }
  });

  it('checks a custom split on the side that the call gives the half unit', async () => {
    const grid = { width: 6.5, depth: 4 };
    const cut = { path: 'splitOverride', value: { cols: [0.5, 3, 3], rows: [4] } };
    const atStart = await run({ grid, set: [{ path: 'fractionalEdgeX', value: 'start' }, cut] });
    expect(atStart.isError).toBe(false);
    expect(atStart.data?.pieces.map((piece) => piece.widthUnits)).toEqual([0.5, 3, 3]);
    expect(piecesOf(opened(atStart.data?.link ?? ''))).toEqual(atStart.data?.pieces);
    expect((await run({ grid, set: [cut] })).isError).toBe(true);
  });

  it('says that a custom split is the cause when its pieces do not fit the bed', async () => {
    const output = await run({
      grid: { width: 8, depth: 4 },
      set: [{ path: 'splitOverride', value: { cols: [8], rows: [4] } }],
    });
    expect(output.data?.outcome).toBe('no-fit');
    expect(output.content).toContain(
      'The custom split in splitOverride has pieces that do not fit'
    );
    expect((await run({ grid: { width: 8, depth: 4 } })).data?.outcome).toBe('split');
  });

  it('names the plate size when a plate apart from its drawer is too large', async () => {
    const output = await run({
      drawer: { width: 300, depth: 200, unit: 'mm' },
      set: [
        { path: 'syncWithLayout', value: false },
        { path: 'baseplateWidth', value: 9 },
        { path: 'baseplateDepth', value: 4 },
      ],
    });
    expect(output.isError).toBe(false);
    expect(output.data?.grid).toEqual({ width: 9, depth: 4 });
    expect(output.data?.overDrawerMm).toBeGreaterThan(0);
    expect(output.content).toContain('or the plate size in baseplateWidth and baseplateDepth');
  });

  it('takes a grid with no measurement, in half units too', async () => {
    const output = await run({ grid: { width: 6.5, depth: 4 } });
    const data = baseplateSetupData.strict().parse(output.data);
    expect(data.grid).toEqual({ width: 6.5, depth: 4 });
    expect(data.drawerMm).toBeUndefined();
    expect(data.plateMm).toEqual({ width: 273, depth: 168 });
    expect(data.link).toBe(
      'https://example.test/baseplate?grid=6.5x4&name=Baseplate+setup&bed=256x256'
    );
    expect(opened(data.link).drawer.measuredMm).toBeUndefined();
  });

  it('prints a small plate in one piece, and has no pieces then', async () => {
    const data = (await run({ grid: { width: 5, depth: 5 } })).data;
    expect(data).toMatchObject({ outcome: 'one-piece', pieces: [], bedLoads: 1 });
  });

  it('says how far the plate is past the drawer', async () => {
    const output = await run({
      drawer: { width: 300, depth: 200, unit: 'mm' },
      set: [{ path: 'paddingLeft', value: 40 }],
    });
    expect(output.isError).toBe(false);
    expect(output.data?.plateMm).toEqual({ width: 337, depth: 200 });
    expect(output.data?.overDrawerMm).toBe(37);
    expect(output.content).toContain('The plate is 37 mm larger than the drawer.');
  });

  it('reads a drawer and a bed in inches', async () => {
    const data = (
      await run({
        drawer: { width: 16, depth: 12, unit: 'in' },
        bed: { width: 10, unit: 'in' },
      })
    ).data;
    expect(data?.drawerMm).toEqual({ width: 406.4, depth: 304.8 });
    expect(data?.bedMm).toEqual({ width: 254, depth: 254 });
  });

  it('gives the same bytes on a second run', async () => {
    const input = { drawer, set: [{ path: 'magnetHoles', value: true }] };
    expect(JSON.stringify(await run(input))).toBe(JSON.stringify(await run(input)));
  });

  it.each([
    ['no drawer and no grid', {}, 'Give either a measured drawer or a grid size.'],
    [
      'a drawer and a grid',
      { drawer, grid: { width: 6, depth: 4 } },
      'Give either a measured drawer or a grid size.',
    ],
    [
      'a drawer under one unit',
      { drawer: { width: 20, depth: 200, unit: 'mm' } },
      '20 x 200 mm does not',
    ],
    [
      'a drawer that the app cannot measure',
      { drawer: { width: 9000, depth: 200, unit: 'mm' } },
      'A drawer must be from ',
    ],
    [
      'a bed under the smallest',
      { drawer, bed: { width: 30, unit: 'mm' } },
      'A print bed must be from 42 to 3000 mm on each side.',
    ],
    [
      'a value out of range',
      { drawer, set: [{ path: 'paddingLeft', value: 500 }] },
      'paddingLeft: ',
    ],
    [
      'a name that is no baseplate setting',
      { drawer, set: [{ path: 'drawerWidth', value: 3 }] },
      'drawerWidth: drawerWidth is not a baseplate setting.',
    ],
    [
      'part of a group that needs its other parts',
      { drawer, set: [{ path: 'screwHoles.enabled', value: true }] },
      'screwHoles.',
    ],
  ])('refuses %s', async (_name, input, reason) => {
    const output = await run(input);
    expect(output.isError).toBe(true);
    expect(output.data).toBeUndefined();
    expect(output.content).toContain(reason);
  });

  it('refuses a grid shift, which needs an open layout, and does not drop it', async () => {
    const output = await run({ drawer, set: [{ path: 'gridShiftX', value: 4 }] });
    expect(output.isError).toBe(true);
    expect(output.data).toBeUndefined();
    expect(output.content).toContain('gridShiftX: ');
    expect(output.content).toContain('needs the open layout');
  });

  it('refuses a change that takes a stored setting away, which a link cannot hold', async () => {
    const output = await run({ drawer, set: [{ path: 'lightweight', value: null }] });
    expect(output.isError).toBe(true);
  });

  it('puts the half unit of a grid on the side that the call names', async () => {
    const output = await run({
      grid: { width: 6.5, depth: 4 },
      bed: { width: 150, unit: 'mm' },
      set: [{ path: 'fractionalEdgeX', value: 'start' }],
    });
    expect(output.isError).toBe(false);
    const layout = opened(output.data?.link ?? '');
    expect(layout.drawer.fractionalEdgeX).toBe('start');
    expect(output.data?.pieces).toEqual(
      splitLayoutBaseplate(layout).pieces.map(({ label, widthUnits, depthUnits }) => ({
        label,
        widthUnits,
        depthUnits,
      }))
    );
  });

  it('holds a full set of settings in a link under the limit of the app', async () => {
    const set = [
      { path: 'magnetHoles', value: true },
      { path: 'magnetCrushRibs', value: true },
      { path: 'connectorNubs', value: true },
      { path: 'connectorStyle', value: 'puzzle' },
      { path: 'overTile', value: true },
      { path: 'cornerRadii', value: { tl: 1, tr: 2, bl: 3, br: 4 } },
      { path: 'screwHoles', value: { enabled: true, diameter: 4, headStyle: 'countersink' } },
      { path: 'stackPrint', value: { enabled: true, gapMm: 0.2, copies: 3 } },
    ];
    const output = await run({ drawer, set });
    expect(output.isError).toBe(false);
    expect(opened(output.data?.link ?? '').baseplateParams).toMatchObject(
      output.data?.settings ?? {}
    );
  });

  describe('with a print file service', () => {
    const asked: { file: string; format: string; kind: PrintFileKind }[] = [];
    const filing = {
      ...context,
      printFileLink: async (file: string, format: DesignExportFormat, kind: PrintFileKind) => {
        asked.push({ file, format, kind });
        return `https://example.test/api/bin-files/${asked.length}`;
      },
    };
    const file = (input: unknown) => runBaseplateSetup(baseplateSetupInput.parse(input), filing);
    beforeEach(() => {
      asked.length = 0;
    });

    it('gives a download link for the layout that the link opens', async () => {
      const output = await file({
        drawer,
        set: [{ path: 'magnetHoles', value: true }],
        exportFormat: 'stl',
      });
      expect(output.isError, output.content).toBe(false);
      expect(asked.map(({ format, kind }) => ({ format, kind }))).toEqual([
        { format: 'stl', kind: 'baseplate' },
      ]);
      const checked = validateImport(JSON.parse(asked[0]?.file ?? '{}'));
      if (!checked.valid) throw new Error(checked.errors.join('; '));
      const linked = opened(output.data?.link ?? '');
      expect(checked.layout.baseplateParams).toEqual(linked.baseplateParams);
      expect(checked.layout.drawer).toEqual(linked.drawer);
      expect(checked.layout.printBedSize).toBe(linked.printBedSize);
      expect(output.data?.fileLink).toBe('https://example.test/api/bin-files/1');
      expect(output.content).toContain('https://example.test/api/bin-files/1');
      expect(output.content).toContain('a ZIP with a print guide');
    });

    it('asks for no file without a format, or for a plate whose pieces do not fit the bed', async () => {
      expect((await file({ drawer })).data?.fileLink).toBeUndefined();
      const over = await file({
        grid: { width: 8, depth: 4 },
        set: [{ path: 'splitOverride', value: { cols: [8], rows: [4] } }],
        exportFormat: 'step',
      });
      expect(over.data?.outcome).toBe('no-fit');
      expect(over.data?.fileLink).toBeUndefined();
      expect(asked).toEqual([]);
    });

    it('keeps the answer when the service gives no link', async () => {
      const output = await runBaseplateSetup(
        baseplateSetupInput.parse({ drawer, exportFormat: '3mf' }),
        { ...context, printFileLink: async () => null }
      );
      expect(output.isError).toBe(false);
      expect(output.data?.fileLink).toBeUndefined();
      expect(output.content).not.toContain('download link');
    });
  });
});
