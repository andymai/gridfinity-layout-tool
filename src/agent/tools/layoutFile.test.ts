import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { readFileSync } from 'node:fs';
import { STAGING_ID } from '@/core/constants';
import { LAYOUT_HASH_PREFIX, decodeLayoutLink } from '@/shared/plan/layoutLink';
import {
  LAYOUT_FILE_BIN_FILES_MAX,
  LAYOUT_FILE_LABEL_PLATES_MAX,
} from '@/shared/plan/layoutPrintFiles';
import { expectOk } from '@/test/testUtils';
import { checkLayoutData, checkLayoutInput } from '../contract/layoutFile';
import type { PrintFileKind } from '../contract/tool';
import { runCheckLayout } from './layoutFile';

const context = { origin: 'https://example.test' };
const CUP = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3 };
const CAPTIONED = { ...CUP, label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'text' } };

const file = (): Record<string, unknown> => ({
  version: '1.0',
  name: 'Bit drawer',
  drawer: { width: 3, depth: 2, height: 6 },
  printBedSize: 256,
  gridUnitMm: 42,
  heightUnitMm: 7,
  categories: [{ id: 'cat', name: 'Bits', color: '#3b82f6' }],
  layers: [
    { id: 'base', name: 'Base', height: 3 },
    { id: 'top', name: 'Top', height: 3 },
  ],
  bins: [
    bin('a', 'base', 0, 0, { label: 'PH2' }),
    bin('b', 'top', 0, 0, { label: 'Spare' }),
    bin('c', STAGING_ID, 0, 0, { label: 'Later' }),
  ],
});

function bin(id: string, layerId: string, x: number, y: number, more: object = {}): object {
  return { id, layerId, x, y, width: 1, depth: 1, height: 3, category: 'cat', notes: '', ...more };
}

const run = (layout: Record<string, unknown>) =>
  runCheckLayout(checkLayoutInput.parse({ layout }), context);

describe('runCheckLayout', () => {
  it('gives the bins by layer, the stash and a link that holds the file', async () => {
    const result = await run(file());
    expect(result.isError).toBe(false);
    const data = checkLayoutData.parse(result.data);
    expect(data.bins.map((b) => [b.label, b.layer, b.color])).toEqual([
      ['PH2', 1, '#3b82f6'],
      ['Spare', 2, '#3b82f6'],
    ]);
    expect(data.stashed).toEqual(['Later']);
    expect(data.findings.map((finding) => finding.code)).toEqual(['binsInStash']);
    expect(result.content).toContain('The app takes "Bit drawer": a 3 x 2 unit grid');
    expect(result.content).toContain('1 bin waits in the stash');
    expect(result.map?.bins).toHaveLength(2);
    expect(data.link.startsWith(`https://example.test/${LAYOUT_HASH_PREFIX}`)).toBe(true);
    const carried = expectOk(await decodeLayoutLink(data.link.slice(data.link.indexOf('=') + 1)));
    expect(JSON.parse(carried)).toEqual(file());
  });

  it('draws the half column and the half row on the side that the file names', async () => {
    const half = {
      ...file(),
      drawer: {
        width: 3.5,
        depth: 2.5,
        height: 6,
        fractionalEdgeX: 'start',
        fractionalEdgeY: 'end',
      },
    };
    const result = await run(half);
    expect(result.map?.grid).toEqual({ width: 3.5, depth: 2.5, fractionalEdgeX: 'start' });
  });

  it('says so when the placement checks find nothing, and draws no map without a bin', async () => {
    const result = await run({ ...file(), bins: [] });
    expect(result.content).toContain('The placement checks of the app found nothing.');
    expect(result.map).toBeNull();
  });

  it('finds a stack that is taller than the drawer, which the import takes', async () => {
    const tall = { ...file(), drawer: { width: 3, depth: 2, height: 5 } };
    const result = await run(tall);
    expect(result.isError).toBe(false);
    expect(result.data?.findings.map((finding) => finding.code)).toContain('binTooTall');
  });

  it('lists each error of a file that the app refuses', async () => {
    const result = await run({
      ...file(),
      bins: [bin('a', 'base', 0, 0), bin('b', 'base', 0, 0), bin('c', 'base', 5, 0)],
    });
    expect(result.isError).toBe(true);
    expect(result.data).toBeUndefined();
    expect(result.content).toContain('- Bin 1 collides with another bin');
    expect(result.content).toContain('- Bin 2 ');
    expect(result.content).toContain('from 0');
  });

  it('shows 30 errors at most', async () => {
    const bins = Array.from({ length: 40 }, (_, i) => bin(`b${i}`, 'nowhere', 0, 0));
    const result = await run({ ...file(), bins });
    expect(result.content.match(/^- Bin /gm)).toHaveLength(30);
    expect(result.content).toContain('- and 10 more.');
  });

  it('counts the bin designs that the link carries, and leaves an assembly out', async () => {
    const result = await run({
      ...file(),
      linkedDesigns: [
        { id: 'pens', name: 'Pen tray', params: {} },
        { id: 'rack', name: 'Rack', kind: 'assembly', envelope: {}, structure: {} },
      ],
    });
    expect(result.data?.designs).toBe(1);
    expect(result.content).toContain('The link carries 1 bin design.');
    expect(result.content).toContain('1 assembly design stays out');
  });

  it('refuses a layout that is too large for a link', async () => {
    let seed = 1;
    const noise = (): string => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed.toString(36);
    };
    const bins = Array.from({ length: 2 }, (_, i) =>
      bin(`b${i}`, STAGING_ID, 0, 0, { notes: Array.from({ length: 2000 }, noise).join('') })
    );
    const result = await run({ ...file(), bins });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('too large for a link');
  });

  it('refuses a file over the size limit at the schema', async () => {
    const huge = { ...file(), purpose: 'a'.repeat(300 * 1024) };
    expect(checkLayoutInput.safeParse({ layout: huge }).success).toBe(false);
    expect(checkLayoutInput.safeParse({ layout: ['not', 'a', 'file'] }).success).toBe(false);
  });

  it('takes the two example files of the format', async () => {
    for (const name of ['layout-minimal', 'layout-full']) {
      const example = JSON.parse(
        readFileSync(`docs/schemas/examples/${name}.json`, 'utf8')
      ) as Record<string, unknown>;
      expect((await run(example)).isError, name).toBe(false);
    }
  });

  describe('with a print file service', () => {
    const asked: { file: string; format: string; kind: PrintFileKind }[] = [];
    const filing = {
      ...context,
      printFileLink: async (file: string, format: string, kind: PrintFileKind) => {
        asked.push({ file, format, kind });
        return `https://example.test/api/bin-files/${asked.length}`;
      },
    };
    const withFile = (layout: Record<string, unknown>, exportFormat?: string) =>
      runCheckLayout(checkLayoutInput.parse({ layout, exportFormat }), filing);
    const designed = (): Record<string, unknown> => ({
      ...file(),
      bins: [bin('a', 'base', 0, 0, { label: 'PH2', linkedDesignId: 'd1' })],
      linkedDesigns: [{ id: 'd1', name: 'Cup', params: CUP }],
    });
    beforeEach(() => {
      asked.length = 0;
    });

    it('gives a download link for the ZIP of the layout file as the call gives it', async () => {
      const result = await withFile(designed(), '3mf');
      expect(result.isError, result.content).toBe(false);
      expect(asked.map(({ format, kind }) => ({ format, kind }))).toEqual([
        { format: '3mf', kind: 'layout' },
      ]);
      expect(JSON.parse(asked[0]?.file ?? '{}')).toEqual(designed());
      expect(result.data?.fileLink).toBe('https://example.test/api/bin-files/1');
      expect(result.content).toContain('https://example.test/api/bin-files/1');
      expect(result.content).toContain('A bin with no design is not in it');
    });

    it('names each design that the ZIP leaves out, and why', async () => {
      const layout = {
        ...designed(),
        bins: [
          bin('a', 'base', 0, 0, { linkedDesignId: 'd1' }),
          bin('b', 'base', 1, 0, { linkedDesignId: 'd2' }),
          bin('c', 'base', 2, 0, { linkedDesignId: 'd3' }),
        ],
        linkedDesigns: [
          { id: 'd1', name: 'Cup', params: CUP },
          { id: 'd2', name: 'Flat', params: { ...CUP, width: 0 } },
        ],
      };
      const result = await withFile(layout, 'stl');
      expect(result.data?.fileLink).toBeDefined();
      expect(result.content).not.toContain('"Cup"');
      expect(result.content).toContain(
        'The server makes no print file for the bins of "Flat": The design file is not one that the bin designer opens.'
      );
      expect(result.content).toContain(
        'The server makes no print file for the bins of design d3: linkedDesigns has no entry for it.'
      );
    });

    it('counts the bins of a design that cannot be built as they stand, and gives the link for the others', async () => {
      const long = {
        ...CUP,
        width: 2,
        compartments: { cols: 5, rows: 1, thickness: 1.2, cells: [0, 1, 2, 3, 4] },
      };
      const layout = {
        ...designed(),
        drawer: { width: 4, depth: 2, height: 10 },
        gridUnitMm: 42,
        gridUnitMmY: 8,
        bins: [
          bin('a', 'base', 0, 0, { width: 2, depth: 1, linkedDesignId: 'd1' }),
          bin('b', 'base', 2, 0, { width: 1, depth: 2, linkedDesignId: 'd1' }),
        ],
        linkedDesigns: [{ id: 'd1', name: 'Long', params: long }],
      };
      const result = await withFile(layout, 'stl');
      expect(result.data?.fileLink).toBeDefined();
      expect(result.content).toContain(
        'The server makes no print file for 1 of the 2 bins of "Long": compartments: '
      );
      const none = await withFile({ ...layout, bins: layout.bins.slice(1) }, 'stl');
      expect(none.data?.fileLink).toBeUndefined();
      expect(none.content).toContain(
        'The server makes no print file for the bins of "Long": compartments: '
      );
      // Both ways round, with the pitch of the layout and not of the turned design.
      const neither = await withFile({ ...layout, gridUnitMm: 8, gridUnitMmY: 7 }, 'stl');
      expect(neither.content).toContain(
        'the bins of "Long": compartments: At the layout\'s grid unit of 8 × 7 mm, the compartments are too small.'
      );
    });

    it('asks for no file when the export makes more bin files than one link makes', async () => {
      // One design, but its label tab prints each bin's own caption: a file for each bin.
      const count = LAYOUT_FILE_BIN_FILES_MAX + 1;
      const tagged = {
        ...file(),
        drawer: { width: count, depth: 2, height: 6 },
        bins: Array.from({ length: count }, (_, x) =>
          bin(`b${x}`, 'base', x, 0, { label: `Drawer ${x}`, linkedDesignId: 'd1' })
        ),
        linkedDesigns: [{ id: 'd1', name: 'Tagged', params: CAPTIONED }],
      };
      const result = await withFile(tagged, 'stl');
      expect(result.isError, result.content).toBe(false);
      expect(result.data?.fileLink).toBeUndefined();
      expect(asked).toEqual([]);
      expect(result.content).toContain(
        `The layout export makes ${count} bin files, and one print file link makes ${LAYOUT_FILE_BIN_FILES_MAX} at most.`
      );
    });

    it('counts the files of the layout that the link carries', async () => {
      // The last two bins have one caption, so they make one file, or two when a margin widens one of them.
      const count = LAYOUT_FILE_BIN_FILES_MAX + 1;
      const layout = {
        ...file(),
        drawer: { width: count, depth: 2, height: 6 },
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingRight: 5, paddingLeft: Infinity },
        bins: Array.from({ length: count }, (_, x) =>
          bin(`b${x}`, 'base', x, 0, {
            label: `Drawer ${Math.min(x, count - 2)}`,
            linkedDesignId: 'd1',
            ...(x === count - 1 ? { extendToMargin: true } : {}),
          })
        ),
        linkedDesigns: [{ id: 'd1', name: 'Tagged', params: CAPTIONED }],
      };
      const result = await withFile(layout, 'stl');
      expect(result.content).not.toContain('one print file link makes');
      expect(result.data?.fileLink).toBeDefined();
      const padded = { ...layout.baseplateParams, paddingLeft: 0 };
      const over = await withFile({ ...layout, baseplateParams: padded }, 'stl');
      expect(over.data?.fileLink).toBeUndefined();
    });

    it('asks for no file when the label plates pass the limit of one link', async () => {
      const sockets = {
        ...DEFAULT_BIN_PARAMS,
        width: 2,
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
        compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
      };
      const stashed = {
        ...file(),
        bins: Array.from({ length: LAYOUT_FILE_LABEL_PLATES_MAX + 1 }, (_, n) =>
          bin(`b${n}`, STAGING_ID, 0, 0, { width: 2, linkedDesignId: 'd1' })
        ),
        linkedDesigns: [{ id: 'd1', name: 'Sockets', params: sockets }],
      };
      const result = await withFile(stashed, 'stl');
      expect(result.data?.fileLink).toBeUndefined();
      expect(asked).toEqual([]);
      expect(result.content).toMatch(
        new RegExp(
          `The layout export makes \\d+ label plates, and one print file link makes ${LAYOUT_FILE_LABEL_PLATES_MAX} at most\\. design_bin gives the file of one design in each call\\.`
        )
      );
    });

    it('asks for no file without a format, or for a layout with no bin design', async () => {
      expect((await withFile(designed())).data?.fileLink).toBeUndefined();
      const plain = await withFile(file(), 'stl');
      expect(plain.data?.fileLink).toBeUndefined();
      expect(asked).toEqual([]);
    });
  });
});
