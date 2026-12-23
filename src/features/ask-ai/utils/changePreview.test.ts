import { describe, expect, it } from 'vitest';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import en from '@/i18n/locales/en';
import { createTestLayout } from '@/test/testUtils';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { STAGING_ID } from '@/core/constants';
import { gridReach, placeChanges, previewChanges } from './changePreview';
import type { GridReach } from './changePreview';

const t = (key: string, vars?: Record<string, unknown>): string =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;
const english = (key: string, vars?: Record<string, unknown>): string =>
  (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name]));
const base = createTestLayout();
const bin = (id: string, x: number, label: string): Bin => ({
  id: binId(id),
  layerId: layerId('layer1'),
  x: gridUnits(x),
  y: gridUnits(0),
  width: gridUnits(1),
  depth: gridUnits(1),
  height: heightUnits(3),
  category: base.categories[0].id,
  label,
  notes: '',
});
const layout = createTestLayout({ bins: [bin('a', 0, 'Pliers'), bin('b', 1, 'Glue')] });
const open = { id: 'layout-1', layout };

describe('previewChanges', () => {
  it('says what each op does and marks the bins that it adds or changes', () => {
    const preview = previewChanges(
      open,
      {
        summary: 'Tidy up',
        ops: [
          {
            op: 'addBin',
            ref: 'm3',
            layer: { id: 'layer1' },
            x: 3,
            y: 0,
            width: 1,
            depth: 1,
            height: 3,
            label: 'M3',
          },
          { op: 'updateBin', bin: { ref: 'm3' }, set: { height: 4 } },
          { op: 'stashBin', bin: { id: 'a' } },
        ],
      },
      english,
      'en'
    );
    expect(preview.lines).toEqual([
      'Add “M3”: 1 × 1 at 3, 0, height 3u',
      'Change “M3”: height 4u',
      'Put “Pliers” in the stash',
    ]);
    if (preview.kind !== 'preview') throw new Error(preview.kind);
    expect(preview.bins.map((b) => [b.label, b.changed])).toEqual([
      ['Glue', false],
      ['M3', true],
    ]);
    expect(preview.stashed).toBe(1);
  });

  it('says where an added or moved bin goes, and what an added bin holds', () => {
    const preview = previewChanges(
      open,
      {
        summary: 'Add a top layer',
        ops: [
          { op: 'addLayer', ref: 'top' },
          {
            op: 'addBin',
            layer: { ref: 'top' },
            x: 0,
            y: 0,
            width: 1,
            depth: 1,
            height: 4,
            label: 'M3',
            category: { id: base.categories[0].id },
            items: ['M3 x 8'],
          },
          {
            op: 'addBin',
            layer: { id: '__staging__' },
            x: 0,
            y: 0,
            width: 2,
            depth: 1,
            height: 3,
          },
          { op: 'moveBin', bin: { id: 'b' }, layer: { ref: 'top' }, x: 2, y: 0 },
          { op: 'moveBin', bin: { id: 'a' }, layer: { id: 'layer1' }, x: 2, y: 0 },
        ],
      },
      english,
      'en'
    );
    expect(preview.lines).toEqual([
      'Add a layer',
      `Add “M3”: 1 × 1 at 0, 0, layer 2, height 4u, category “${base.categories[0].name}”, holds M3 x 8`,
      'Add a bin: 2 × 1 in the stash, height 3u',
      'Move “Glue” to 2, 0 on layer 2',
      'Move “Pliers” to 2, 0 on layer 1',
    ]);
  });

  it('says the size of the new print bed, also of a square bed that gives only its width', () => {
    const preview = previewChanges(
      open,
      {
        summary: 'Bed',
        ops: [
          { op: 'setPrintBed', width: 180 },
          { op: 'setPrintBed', width: 300, depth: 250 },
        ],
      },
      english,
      'en'
    );
    expect(preview.lines).toEqual([
      'Set the print bed to 180 × 180 mm',
      'Set the print bed to 300 × 250 mm',
    ]);
  });

  it('names the side of the half column and the half row with the sidebar button titles', () => {
    const half = {
      id: 'layout-1',
      layout: {
        ...layout,
        drawer: { ...layout.drawer, width: gridUnits(6.5), depth: gridUnits(4.5) },
      },
    };
    const preview = previewChanges(
      half,
      {
        summary: 'Half units',
        ops: [
          { op: 'setHalfUnitEdge', column: 'left', row: 'front' },
          { op: 'setHalfUnitEdge', row: 'back' },
        ],
      },
      english,
      'en'
    );
    expect(preview.lines).toEqual([
      'Place half-unit column on the left, Place half-unit row at the bottom',
      'Place half-unit row at the top',
    ]);
    if (preview.kind !== 'preview') throw new Error(preview.kind);
    expect(preview.grid).toEqual({ width: 6.5, depth: 4.5, fractionalEdgeX: 'start' });
  });

  it('says the new grid size, and draws the map at that size with the bins that stay', () => {
    const preview = previewChanges(
      open,
      { summary: 'Smaller drawer', ops: [{ op: 'setGridSize', width: 1, depth: 6.5 }] },
      english,
      'en'
    );
    expect(preview.lines).toEqual(['Resize the grid to 1 × 6.5']);
    if (preview.kind !== 'preview') throw new Error(preview.kind);
    expect(preview.grid).toEqual({ width: 1, depth: 6.5 });
    expect(preview.bins.map((b) => b.label)).toEqual(['Pliers']);
    expect(preview.stashed).toBe(1);
  });

  it('names each value that an update sets', () => {
    const preview = previewChanges(
      open,
      {
        summary: 'Sort the tools',
        ops: [
          { op: 'addCategory', ref: 'tools', name: 'Tools' },
          {
            op: 'updateBin',
            bin: { id: 'a' },
            set: {
              width: 2,
              height: 6,
              label: 'Big pliers',
              category: { ref: 'tools' },
              items: ['Pliers', 'Cutters'],
            },
          },
          { op: 'updateBin', bin: { id: 'b' }, set: { label: '', items: [] } },
        ],
      },
      english,
      'en'
    );
    expect(preview.lines.slice(1)).toEqual([
      'Change “Pliers”: size 2 × 1, height 6u, name “Big pliers”, category “Tools”, holds Pliers and Cutters',
      'Change “Glue”: no name, holds nothing',
    ]);
  });

  it('marks a bin that only locks or only unlocks as changed', () => {
    const changed = (from: boolean): (readonly [string, boolean])[] => {
      const layout: Layout = {
        ...open.layout,
        bins: open.layout.bins.map((bin) => (bin.id === 'a' ? { ...bin, locked: from } : bin)),
      };
      const preview = previewChanges(
        { ...open, layout },
        {
          summary: 'Lock',
          ops: [{ op: 'updateBin', bin: { id: 'a' }, set: { locked: !from } }],
        },
        english,
        'en'
      );
      if (preview.kind !== 'preview') throw new Error(preview.kind);
      return preview.bins.map((bin) => [bin.label, bin.changed]);
    };
    for (const from of [false, true]) {
      expect(changed(from)).toEqual([
        ['Pliers', true],
        ['Glue', false],
      ]);
    }
  });

  it('names the size lock as the inspector does', () => {
    const { lines } = previewChanges(
      open,
      {
        summary: 'Lock',
        ops: [
          { op: 'updateBin', bin: { id: 'a' }, set: { locked: true } },
          { op: 'updateBin', bin: { id: 'b' }, set: { height: 4, locked: false } },
        ],
      },
      english,
      'en'
    );
    expect(lines).toEqual([
      'Change “Pliers”: Lock size: On',
      'Change “Glue”: height 4u, Lock size: Off',
    ]);
  });

  it('names the design that an update links a bin to, by the name that the card carries', () => {
    const lines = (designs?: Record<string, string>): readonly string[] =>
      previewChanges(
        open,
        {
          summary: 'Link the bins',
          ops: [
            { op: 'updateBin', bin: { id: 'a' }, set: { height: 4, design: 'design_1' } },
            { op: 'updateBin', bin: { id: 'b' }, set: { design: null } },
          ],
        },
        english,
        'en',
        designs
      ).lines;
    expect(lines({ design_1: 'Screw bin' })).toEqual([
      'Change “Pliers”: height 4u, linked design “Screw bin”',
      'Change “Glue”: no linked design',
    ]);
    // A design that the card has no name for shows its id, never a key of every object.
    expect(lines()[0]).toBe('Change “Pliers”: height 4u, linked design “design_1”');
    expect(lines({})[0]).toContain('linked design “design_1”');
  });

  it("shows the design's slant where null leaves a linked bin leaning by its design", () => {
    registerLinkedSlantResolver((id) =>
      id === 'leaning'
        ? { width: 1, depth: 1, height: 3, config: { angleDeg: 20, side: 'left' } }
        : undefined
    );
    try {
      const linked = createTestLayout({
        bins: [
          { ...bin('a', 0, 'Pliers'), linkedDesignId: designId('leaning') },
          bin('b', 1, 'Glue'),
        ],
      });
      const lines = previewChanges(
        { id: 'layout-1', layout: linked },
        {
          summary: 'Clear the slants',
          ops: [
            { op: 'updateBin', bin: { id: 'a' }, set: { slant: null } },
            { op: 'updateBin', bin: { id: 'b' }, set: { design: 'leaning', slant: null } },
            { op: 'updateBin', bin: { id: 'a' }, set: { design: null, slant: null } },
            {
              op: 'addBin',
              ref: 'new',
              layer: { id: 'layer1' },
              x: 2,
              y: 0,
              width: 1,
              depth: 1,
              height: 3,
              label: 'Tape',
            },
            { op: 'updateBin', bin: { ref: 'new' }, set: { design: 'leaning', slant: null } },
          ],
        },
        english,
        'en'
      ).lines;
      expect(lines).toEqual([
        'Change “Pliers”: Slant: On, Angle: 20°, Leans toward: Left, End support: Off',
        'Change “Glue”: linked design “leaning”, Slant: On, Angle: 20°, Leans toward: Left, End support: Off',
        'Change “Pliers”: no linked design, Slant: Off',
        'Add “Tape”: 1 × 1 at 2, 0, height 3u',
        'Change “Tape”: linked design “leaning”, Slant: On, Angle: 20°, Leans toward: Left, End support: Off',
      ]);
    } finally {
      registerLinkedSlantResolver(null);
    }
  });

  it('shows Off where null leaves a linked bin upright in the drawer margin', () => {
    registerLinkedSlantResolver((id) =>
      id === 'leaning'
        ? { width: 1, depth: 1, height: 3, config: { angleDeg: 20, side: 'left' } }
        : undefined
    );
    try {
      const linked = createTestLayout({
        bins: [
          { ...bin('a', 0, 'Pliers'), linkedDesignId: designId('leaning') },
          bin('b', 1, 'Glue'),
        ],
      });
      const padded: Layout = {
        ...linked,
        baseplateParams: {
          magnetHoles: false,
          magnetDiameter: 6,
          magnetDepth: 2,
          paddingLeft: 0,
          paddingRight: 0,
          paddingFront: 6,
          paddingBack: 0,
        } as Layout['baseplateParams'],
      };
      const preview = previewChanges(
        { id: 'layout-1', layout: padded },
        {
          summary: 'Reach the margin',
          ops: [{ op: 'updateBin', bin: { id: 'a' }, set: { extendToMargin: true, slant: null } }],
        },
        english,
        'en'
      );
      expect(preview.kind).toBe('preview');
      expect(preview.lines[0]).toContain('Slant: Off');
      expect(preview.lines[0]).not.toContain('Angle');
    } finally {
      registerLinkedSlantResolver(null);
    }
  });

  it("names the slant that an update writes in the inspector's words, and outlines the bin", () => {
    const preview = previewChanges(
      open,
      {
        summary: 'Lean the glue bin',
        ops: [
          {
            op: 'updateBin',
            bin: { id: 'b' },
            set: { slant: { angleDeg: 30, side: 'right', endSupport: true } },
          },
          { op: 'updateBin', bin: { id: 'a' }, set: { slant: null } },
        ],
      },
      english,
      'en'
    );
    expect(preview.lines).toEqual([
      'Change “Glue”: Slant: On, Angle: 30°, Leans toward: Right, End support: On',
      'Change “Pliers”: Slant: Off',
    ]);
    if (preview.kind !== 'preview') throw new Error(preview.kind);
    expect(preview.bins.map((b) => [b.label, b.changed])).toEqual([
      ['Pliers', false],
      ['Glue', true],
    ]);
  });

  it('outlines a bin whose items alone change', () => {
    const preview = previewChanges(
      open,
      {
        summary: 'Fill the glue bin',
        ops: [{ op: 'updateBin', bin: { id: 'b' }, set: { items: ['Glue stick'] } }],
      },
      t,
      'en'
    );
    if (preview.kind !== 'preview') throw new Error(preview.kind);
    expect(preview.bins.map((b) => [b.label, b.changed])).toEqual([
      ['Pliers', false],
      ['Glue', true],
    ]);
  });

  it('gives the reason when the set no longer fits the layout', () => {
    const preview = previewChanges(
      open,
      {
        summary: 'Overlap',
        ops: [{ op: 'addBin', layer: { id: 'layer1' }, x: 0, y: 0, width: 1, depth: 1, height: 3 }],
      },
      t,
      'en'
    );
    expect(preview).toMatchObject({ kind: 'refused', reason: expect.stringContaining('collides') });
  });

  it('shows nothing to apply without a layout of the reader own', () => {
    expect(previewChanges(null, { summary: 'x', ops: [] }, t, 'en')).toEqual({
      kind: 'unavailable',
      lines: [],
    });
  });
});

describe('placeChanges', () => {
  const after = (bins: Bin[]) => placeChanges(layout, createTestLayout({ bins }));
  const pliers = bin('a', 0, 'Pliers');
  const glue = bin('b', 1, 'Glue');

  it('finds nothing when the set changes no bin', () => {
    expect(after([pliers, glue])).toEqual({ bins: [], leaving: [] });
  });

  it('gives an added bin, and no bin leaves for it', () => {
    const added = bin('c', 3, 'M3');
    expect(after([pliers, glue, added])).toEqual({ bins: [added], leaving: [] });
  });

  it('gives a moved or resized bin as it ends up, and marks its place now', () => {
    const moved = { ...pliers, x: gridUnits(4) };
    expect(after([moved, glue])).toEqual({ bins: [moved], leaving: [pliers.id] });
    const wider = { ...glue, width: gridUnits(2) };
    expect(after([pliers, wider])).toEqual({ bins: [wider], leaving: [glue.id] });
    const up = { ...glue, layerId: layerId('layer2') };
    expect(after([pliers, up])).toEqual({ bins: [up], leaving: [glue.id] });
  });

  it('gives a bin that changes in its place, and keeps it there', () => {
    const renamed = { ...pliers, label: 'Cutters' };
    expect(after([renamed, glue])).toEqual({ bins: [renamed], leaving: [] });
    const taller = { ...glue, height: heightUnits(5) };
    expect(after([pliers, taller])).toEqual({ bins: [taller], leaving: [] });
    const filled = { ...glue, items: [{ id: 'i1', name: 'Tube' }] };
    expect(after([pliers, filled])).toEqual({ bins: [filled], leaving: [] });
    const linked = { ...glue, linkedDesignId: designId('design_1') };
    expect(after([pliers, linked])).toEqual({ bins: [linked], leaving: [] });
  });

  it('gives a bin whose drawer margin or taper changes, and keeps it in its place', () => {
    const wide = { ...glue, extendToMargin: true };
    expect(after([pliers, wide])).toEqual({ bins: [wide], leaving: [] });
    const flare = { profile: 'chamfer' as const, bandHeight: 14, enabled: true, flare: 2 };
    const tapered = { ...glue, marginTaper: flare };
    const before = createTestLayout({ bins: [pliers, tapered] });
    const flared = { ...glue, marginTaper: { ...flare, flare: 4 } };
    expect(placeChanges(before, createTestLayout({ bins: [pliers, flared] }))).toEqual({
      bins: [flared],
      leaving: [],
    });
    const reordered = {
      ...glue,
      marginTaper: { flare: 2, enabled: true, bandHeight: 14, profile: 'chamfer' as const },
    };
    expect(placeChanges(before, createTestLayout({ bins: [pliers, reordered] }))).toEqual({
      bins: [],
      leaving: [],
    });
  });

  it('gives a bin whose shape changes, and marks its place now', () => {
    // A 2x2 L: its back-right 1x1 unit is empty.
    const cellMask = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    const square = { ...pliers, width: gridUnits(2), depth: gridUnits(2) };
    const before = createTestLayout({ bins: [square] });
    const shaped = { ...square, cellMask };
    expect(placeChanges(before, createTestLayout({ bins: [shaped] }))).toEqual({
      bins: [shaped],
      leaving: [pliers.id],
    });
    const turned = { ...shaped, halfTurned: true };
    const fromShaped = createTestLayout({ bins: [shaped] });
    expect(placeChanges(fromShaped, createTestLayout({ bins: [turned] }))).toEqual({
      bins: [turned],
      leaving: [pliers.id],
    });
  });

  it('marks a deleted bin and a stashed bin, and gives no bin for either', () => {
    expect(after([glue])).toEqual({ bins: [], leaving: [pliers.id] });
    const stashed = { ...glue, layerId: STAGING_ID };
    expect(after([pliers, stashed])).toEqual({ bins: [], leaving: [glue.id] });
  });

  it('leaves out the bins of the stash on both sides', () => {
    const waiting = { ...bin('s', 0, 'Spare'), layerId: STAGING_ID };
    const before = createTestLayout({ bins: [pliers, waiting] });
    expect(placeChanges(before, createTestLayout({ bins: [pliers] }))).toEqual({
      bins: [],
      leaving: [],
    });
    const placed = { ...waiting, layerId: layerId('layer1'), x: gridUnits(5) };
    expect(placeChanges(before, createTestLayout({ bins: [pliers, placed] }))).toEqual({
      bins: [placed],
      leaving: [],
    });
  });
});

describe('gridReach', () => {
  const pliers = bin('a', 0, 'Pliers');
  const glue = bin('b', 1, 'Glue');
  const upper = { ...bin('u', 0, 'Tape'), layerId: layerId('layer2') };
  const layers = [
    { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
    { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
  ];
  const before = createTestLayout({ layers, bins: [pliers, glue, upper] });
  const reach = (bins: Bin[], open: string, after = layers): GridReach =>
    gridReach(placeChanges(before, createTestLayout({ layers: after, bins })), before, open);

  it('is the open layer when it holds each bin that changes or leaves', () => {
    const moved = { ...pliers, x: gridUnits(4) };
    expect(reach([moved, glue, upper], 'layer1')).toBe('open');
  });

  it('is other layers for a bin that ends up on another layer of the layout', () => {
    const raised = { ...glue, layerId: layerId('layer2'), x: gridUnits(3) };
    expect(reach([pliers, raised, upper], 'layer2')).toBe('layers');
    expect(reach([pliers, glue, upper, { ...bin('n', 2, 'New') }], 'layer2')).toBe('layers');
  });

  it('is other layers for a bin that leaves another layer', () => {
    expect(reach([pliers, glue], 'layer1')).toBe('layers');
    expect(reach([pliers, glue], 'layer2')).toBe('open');
  });

  it('is a new layer for a bin on a layer that the set adds, also with changes on the open layer', () => {
    const added = [...layers, { id: layerId('added'), name: 'Layer 3', height: heightUnits(3) }];
    const onNew = { ...bin('n', 2, 'New'), layerId: layerId('added') };
    expect(reach([pliers, glue, upper, onNew], 'layer1', added)).toBe('newLayer');
    const moved = { ...pliers, x: gridUnits(4) };
    expect(reach([moved, glue, upper, onNew], 'layer1', added)).toBe('newLayer');
  });

  it('is the open layer for a set that adds a layer and puts no bin on it', () => {
    const added = [...layers, { id: layerId('added'), name: 'Layer 3', height: heightUnits(3) }];
    const moved = { ...pliers, x: gridUnits(4) };
    expect(reach([moved, glue, upper], 'layer1', added)).toBe('open');
  });
});
