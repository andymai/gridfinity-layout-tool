import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import { TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { generateToolSet } from '@/shared/toolSets/generateToolSet';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { pocketRows } from './pocketRows';

const t = (key: string, vars?: Record<string, unknown>): string =>
  (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = vars?.[name];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  });

const pocket = {
  shape: 'rectangle',
  x: 2,
  y: 20,
  width: 10,
  depth: 8,
  rotation: 0,
  cutDepth: 5,
  label: '',
};

describe('pocketRows', () => {
  it('lists an added, a removed and a changed pocket, with each field that moves', () => {
    const rows = pocketRows(
      [
        { path: 'cutouts.n1', from: null, to: { ...pocket, label: 'Bits' } },
        { path: 'cutouts.c1', from: { ...pocket, shape: 'circle' }, to: null },
        {
          path: 'cutouts.p1',
          from: pocket,
          to: { ...pocket, x: 4.04, rotation: 90, label: 'Pliers' },
        },
      ],
      t
    );
    expect(rows.map((row) => row.text)).toEqual([
      'Add a Rectangle “Bits”, 10 × 8 mm at x 2, y 20',
      'Remove the Circle, 10 × 8 mm at x 2, y 20',
      'Change the Rectangle, 10 × 8 mm at x 2, y 20',
    ]);
    expect(rows[0].details).toEqual(['Cut depth: 5 mm']);
    expect(rows[2].details).toEqual([
      'X position: 2 mm → 4.04 mm',
      'Rotation: 0° → 90°',
      'Label: "" → "Pliers"',
    ]);
  });

  it("names a change of label type with the editor's words, and the label that a socket turns on with it", () => {
    const socket = { ...pocket, labelMode: 'socket', engraveLabel: true };
    const rows = pocketRows(
      [
        { path: 'cutouts.s1', from: socket, to: { ...socket, labelMode: 'engrave' } },
        { path: 'cutouts.e1', from: pocket, to: socket },
        { path: 'cutouts.e2', from: pocket, to: { ...pocket, labelMode: 'engrave' } },
        { path: 'cutouts.n1', from: null, to: socket },
        { path: 'cutouts.n2', from: null, to: { ...pocket, labelMode: 'engrave' } },
      ],
      t
    );
    expect(rows.map((row) => row.details)).toEqual([
      ['Label type: Socket → Engrave'],
      ['Label type: Engrave → Socket'],
      [],
      ['Cut depth: 5 mm', 'Label type: Socket'],
      ['Cut depth: 5 mm'],
    ]);
  });

  it('words a raised shape with the labels of the raised board: height, top round and root flare', () => {
    const peg = { ...pocket, shape: 'circle', cutDepth: 8, clearance: 0.4, chamferWidth: 1 };
    const rows = pocketRows(
      [
        { path: 'raisedShapes.n1', from: null, to: { ...peg, scoopRadiusW: 2, scoopRadiusD: 2 } },
        { path: 'raisedShapes.r2', from: peg, to: null },
        {
          path: 'raisedShapes.r1',
          from: peg,
          to: { ...peg, cutDepth: 12, scoopRadiusW: 1, scoopRadiusD: 1, chamferWidth: 0.5 },
        },
      ],
      t
    );
    expect(rows.map((row) => row.text)).toEqual([
      'Add a raised shape: Circle, 10 × 8 mm at x 2, y 20',
      'Remove a raised shape: Circle, 10 × 8 mm at x 2, y 20',
      'Change a raised shape: Circle, 10 × 8 mm at x 2, y 20',
    ]);
    expect(rows[0].details).toEqual([
      'Height: 8 mm',
      'Top round: 2 mm',
      'Root flare: 1 mm',
      'Entry edge: Chamfer',
    ]);
    expect(rows[2].details).toEqual([
      'Height: 8 mm → 12 mm',
      'Top round: 0 mm → 1 mm',
      'Root flare: 1 mm → 0.5 mm',
    ]);
  });

  it('shows both axes of a top round that differs on them, as the split control does', () => {
    const post = { ...pocket, shape: 'rectangle', cutDepth: 8 };
    const rows = pocketRows(
      [
        {
          path: 'raisedShapes.r1',
          from: { ...post, scoopRadiusW: 1, scoopRadiusD: 3 },
          to: { ...post, scoopRadiusW: 1, scoopRadiusD: 1 },
        },
        {
          path: 'raisedShapes.n1',
          from: null,
          to: { ...post, scoopRadiusW: 2, scoopRadiusD: 0.5 },
        },
      ],
      t
    );
    expect(rows[0].details).toEqual(['Top round: 1 × 3 mm → 1 mm']);
    expect(rows[1].details).toEqual(['Height: 8 mm', 'Top round: 2 × 0.5 mm']);
  });

  it('shows the flare profile and the copies of a raised shape that a change adds or moves', () => {
    const grid = { mode: 'grid', cols: 3, rows: 2, pitchX: 12, pitchY: 12 };
    const peg = { ...pocket, shape: 'circle', cutDepth: 8, chamferWidth: 1 };
    const rows = pocketRows(
      [
        {
          path: 'raisedShapes.n1',
          from: null,
          to: { ...peg, entryProfile: 'round', array: grid },
        },
        {
          path: 'raisedShapes.r1',
          from: { ...peg, array: grid },
          to: { ...peg, entryProfile: 'round' },
        },
      ],
      t
    );
    expect(rows[0].details).toEqual([
      'Height: 8 mm',
      'Root flare: 1 mm',
      'Entry edge: Round',
      'This goes for all 6 copies of its repeat',
    ]);
    expect(rows[1].details).toEqual(['Entry edge: Chamfer → Round', 'Repeat: 6 → 1']);
  });

  it('names the preset and the handle side of an added knife slot with the editor labels', () => {
    const santoku = {
      ...pocket,
      shape: 'knifeSlot',
      width: 196,
      depth: 3,
      cutDepth: 48,
      rotation: 90,
      knife: { presetId: 'santoku7', bladeLengthMm: 180, openEnd: 'start' },
    };
    const custom = { ...santoku, knife: { bladeLengthMm: 150 } };
    const rows = pocketRows(
      [
        { path: 'cutouts.k1', from: null, to: { ...santoku, label: 'Santoku' } },
        { path: 'cutouts.k2', from: null, to: custom },
      ],
      t
    );
    expect(rows.map((row) => row.text)).toEqual([
      'Add a Knife slot “Santoku”, 196 × 3 mm at x 2, y 20',
      'Add a Knife slot, 196 × 3 mm at x 2, y 20',
    ]);
    expect(rows.map((row) => row.details)).toEqual([
      ['Preset: Santoku 7"', 'Handle side: Start', 'Cut depth: 48 mm', 'Rotation: 90°'],
      ['Handle side: Enclosed', 'Cut depth: 48 mm', 'Rotation: 90°'],
    ]);
  });

  it("names what the editor's own write changes beside the fields: depth mode, group and the rest", () => {
    const grouped = { ...pocket, groupId: 'g', groupOp: 'subtract', depthMode: 'through' };
    const [row] = pocketRows(
      [
        {
          path: 'cutouts.p1',
          from: grouped,
          to: { ...pocket, cutDepth: 4, groupId: null, chamferWidth: 1 },
        },
      ],
      t
    );
    expect(row.details).toEqual([
      'Cut depth: 5 mm → 4 mm',
      'Depth mode: Through → Fixed',
      'Leaves its group, so it cuts on its own',
      'Other settings change as the cutout editor writes them',
    ]);
  });

  it("says that a pocket hides or shows with the shape list's own labels, and nothing else", () => {
    const [hidden, shown] = pocketRows(
      [
        { path: 'cutouts.p1', from: pocket, to: { ...pocket, hidden: true } },
        { path: 'cutouts.p2', from: { ...pocket, hidden: true }, to: { ...pocket, x: 4 } },
      ],
      t
    );
    expect(hidden.details).toEqual(['Hide (removes the cut)']);
    expect(shown.details).toEqual(['Show (restores the cut)', 'X position: 2 mm → 4 mm']);
  });

  it('says that a removal or a change goes for every copy of a repeat', () => {
    const repeat = {
      mode: 'grid',
      cols: 3,
      rows: 2,
      pitchX: 12,
      pitchY: 12,
      count: 1,
      radius: 0,
      startAngle: 0,
    };
    const repeated = { ...pocket, array: repeat };
    const rows = pocketRows(
      [
        { path: 'cutouts.r', from: repeated, to: null },
        { path: 'cutouts.s', from: repeated, to: { ...repeated, cutDepth: 7 } },
      ],
      t
    );
    expect(rows.map((row) => row.details)).toEqual([
      ['This goes for all 6 copies of its repeat'],
      ['Cut depth: 5 mm → 7 mm', 'This goes for all 6 copies of its repeat'],
    ]);
  });

  it('gives a new polygon its turn and its sides', () => {
    const [row] = pocketRows(
      [
        {
          path: 'cutouts.h',
          from: null,
          to: { ...pocket, shape: 'polygon', rotation: 30, sides: 6 },
        },
      ],
      t
    );
    expect(row.details).toEqual(['Cut depth: 5 mm', 'Rotation: 30°', 'Sides: 6']);
  });

  it('shows the fit that a new pocket starts with, and leaves out a fit of zero', () => {
    const traced = { ...pocket, shape: 'path', clearance: 0.65, chamferWidth: 0.8 };
    const rows = pocketRows(
      [
        { path: 'cutouts.a', from: null, to: traced },
        { path: 'cutouts.b', from: null, to: { ...traced, entryProfile: 'round' } },
        { path: 'cutouts.c', from: null, to: { ...traced, clearance: 0, chamferWidth: 0 } },
      ],
      t
    );
    expect(rows.map((row) => row.details)).toEqual([
      ['Cut depth: 5 mm', 'Clearance: 0.65 mm', 'Entry chamfer: 0.8 mm'],
      ['Cut depth: 5 mm', 'Clearance: 0.65 mm', 'Entry round: 0.8 mm'],
      ['Cut depth: 5 mm'],
    ]);
  });

  it('reads a trapezoid by its end widths, new or changed', () => {
    const chisel = { ...pocket, shape: 'trapezoid', width: 20, depth: 40, taper: 0.4 };
    const [added, changed] = pocketRows(
      [
        { path: 'cutouts.z', from: null, to: chisel },
        { path: 'cutouts.y', from: chisel, to: { ...chisel, taper: -0.5 } },
      ],
      t
    );
    expect(added.text).toBe('Add a Trapezoid, 20 × 40 mm at x 2, y 20');
    expect(added.details).toEqual(['Cut depth: 5 mm', 'Top width: 12 mm', 'Bottom width: 20 mm']);
    expect(changed.details).toEqual(['Top width: 12 mm → 20 mm', 'Bottom width: 20 mm → 10 mm']);
  });

  it('names a shape that it does not know as it is, and skips a row with no pocket', () => {
    const rows = pocketRows(
      [
        { path: 'cutouts.z', from: null, to: { ...pocket, shape: 'blob' } },
        { path: 'cutouts.w', from: null, to: null },
      ],
      t
    );
    expect(rows.map((row) => row.text)).toEqual(['Add a blob, 10 × 8 mm at x 2, y 20']);
  });

  it('lists a new tool set once, by its name, in place of its parts', () => {
    const recipe = {
      family: 'combinationWrench',
      units: 'metric',
      sizes: ['13', '8', '10'],
      style: 'flat',
      clearanceMm: 0.4,
      labelSizeMm: 5,
      fingerChannel: true,
    };
    const part = (id: string, extra: Record<string, unknown> = {}) => ({
      path: `cutouts.${id}`,
      from: null,
      to: { ...pocket, shape: 'path', parentGroups: ['S1'], ...extra },
    });
    const rows = pocketRows(
      [
        { path: 'cutouts.p1', from: pocket, to: { ...pocket, x: 4 } },
        part('w8'),
        part('w10'),
        part('ch', { shape: 'slot', toolSetPart: 'channel' }),
        { path: 'cutouts.n1', from: null, to: pocket },
        { path: 'cutoutToolSets.S1', from: null, to: recipe },
      ],
      t
    );
    expect(rows.map((row) => [row.key, row.text])).toEqual([
      ['cutouts.p1', 'Change the Rectangle, 10 × 8 mm at x 2, y 20'],
      ['cutoutToolSets.S1', 'Add a tool set: Wrenches 8 to 13 mm'],
      ['cutouts.n1', 'Add a Rectangle, 10 × 8 mm at x 2, y 20'],
    ]);
    expect(rows[1].details).toEqual([
      '10 × 8 mm at x 2, y 20',
      'Sizes: 8, 10, 13',
      'Fit clearance: 0.4 mm',
      'Engrave sizes: 5 mm',
      'Finger channel',
    ]);

    // Without a channel among its parts, the generator dropped it, and the card does not name it.
    const [plain] = pocketRows(
      [
        part('w8'),
        {
          path: 'cutoutToolSets.S1',
          from: null,
          to: { ...recipe, units: 'sae', sizes: ['1/2'], labelSizeMm: 0 },
        },
      ],
      t
    );
    expect(plain.text).toBe('Add a tool set: Wrenches 1/2 to 1/2 in');
    expect(plain.details).toEqual([
      '10 × 8 mm at x 2, y 20',
      'Sizes: 1/2',
      'Fit clearance: 0.4 mm',
    ]);
  });

  it('measures a hex key set with a tilted channel as the generator does', () => {
    const recipe: ToolSetSpec = {
      family: 'hexKey',
      units: 'sae',
      sizes: [...(TOOL_FAMILIES.hexKey.presets.sae.at(1) ?? [])],
      style: 'flat',
      clearanceMm: 0.4,
      labelSizeMm: 5,
      fingerChannel: true,
    };
    let n = 0;
    const set = generateToolSet(recipe, TOOL_FAMILIES.hexKey, {
      setId: 'S1',
      idFor: () => `c${n++}`,
      names: { pocket: (s) => s, channel: '' },
    });
    if (!set) throw new Error('expected a set');
    expect(set.cutouts.find((c) => c.shape === 'slot')?.rotation).not.toBe(0);
    const [row] = pocketRows(
      [
        ...set.cutouts.map((c) => ({ path: `cutouts.${c.id}`, from: null, to: c })),
        { path: 'cutoutToolSets.S1', from: null, to: recipe },
      ],
      t
    );
    const mm = (v: number) => (Math.round(v * 100) / 100).toString();
    expect(row.text).toBe('Add a tool set: Hex keys 0.050 to 3/8 in');
    expect(row.details[0]).toBe(`${mm(set.width)} × ${mm(set.depth)} mm at x 0, y 0`);
  });

  it("names each arrange op by the editor's label for its tool, before the pockets it moves", () => {
    const rows = pocketRows(
      [
        { path: 'arrange.1', from: null, to: { kind: 'arrange', gap: 3, turn: true } },
        { path: 'align.1', from: null, to: { kind: 'align', ids: ['a', 'b'], mode: 'middleY' } },
        { path: 'distribute.1', from: null, to: { kind: 'distribute', ids: [], axis: 'vertical' } },
        { path: 'center.1', from: null, to: { kind: 'center', axis: 'both' } },
        { path: 'flip.1', from: null, to: { kind: 'flip', ids: ['a'], axis: 'horizontal' } },
        {
          path: 'fit.1',
          from: null,
          to: { kind: 'fit', smallest: { width: 2, depth: 1.5 } },
        },
        { path: 'applyFix.1', from: null, to: { kind: 'applyFix', fix: 'floor' } },
        { path: 'applyFix.2', from: null, to: { kind: 'applyFix', fix: 'island' } },
        {
          path: 'smooth.1',
          from: null,
          to: { kind: 'smooth', id: 'p1', simplify: 0.5, curves: true, roundInside: 2 },
        },
        {
          path: 'smooth.2',
          from: null,
          to: { kind: 'smooth', id: 'p1', simplify: 0, straighten: true, curves: false },
        },
        { path: 'cutouts.p1', from: pocket, to: { ...pocket, x: 4 } },
      ],
      t
    );
    expect(rows.map((row) => [row.key, row.text, row.details])).toEqual([
      ['arrange.1', 'Auto-arrange', ['Gap: 3 mm', 'Turn shapes to fit']],
      ['align.1', 'Center vertically', []],
      ['distribute.1', 'Distribute vertically', []],
      ['center.1', 'Center in bin', []],
      ['flip.1', 'Flip horizontal', []],
      ['fit.1', 'Auto-arrange', ['Smallest bin: 2 × 1.5 units']],
      ['applyFix.1', 'Leave 1.2 mm', []],
      ['applyFix.2', 'Remove thin islands', []],
      [
        'smooth.1',
        'Outline',
        ['Simplify: 0.5 mm', 'Smooth into curves', 'Round inside corners: 2 mm'],
      ],
      ['smooth.2', 'Outline', ['Straighten edges']],
      ['cutouts.p1', 'Change the Rectangle, 10 × 8 mm at x 2, y 20', ['X position: 2 mm → 4 mm']],
    ]);
  });
});

describe('a cleanup that drops islands', () => {
  it('names how many islands the pocket keeps', () => {
    const traced = { id: 'g', shape: 'path', x: 2, y: 3, width: 40, depth: 30, holes: [[], []] };
    const rows = pocketRows(
      [{ path: 'cutouts.g', from: traced, to: { ...traced, holes: undefined } }],
      t
    );
    expect(rows.at(0)?.details).toContain('Islands: 2 → 0');
  });
});
