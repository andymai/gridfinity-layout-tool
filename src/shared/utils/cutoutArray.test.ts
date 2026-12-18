import { describe, it, expect } from 'vitest';
import {
  arrayCopyId,
  isCopyOf,
  arrayInstances,
  arrayInstanceCount,
  defaultArrayConfig,
  arrayFieldBounds,
  arrayInstancesOverlap,
  fillBinCounts,
  expandCutoutArray,
  expandCutoutGroup,
  groupRepeatConfig,
  arrayLabelCounts,
  labelledInstances,
  type ArrayInstance,
} from './cutoutArray';
import type { Cutout, CutoutArrayConfig } from '@/features/bin-designer/types';

function cfg(overrides: Partial<CutoutArrayConfig> = {}): CutoutArrayConfig {
  return {
    mode: 'grid',
    cols: 3,
    rows: 2,
    pitchX: 10,
    pitchY: 8,
    count: 6,
    radius: 20,
    startAngle: 0,
    rotateToCenter: true,
    ...overrides,
  };
}

const master = (insts: ArrayInstance[]) => insts.find((i) => i.isMaster);

describe('grid mode', () => {
  it('places cols × rows instances with the master at the origin', () => {
    const insts = arrayInstances(cfg({ mode: 'grid', cols: 3, rows: 2 }));
    expect(insts).toHaveLength(6);
    const m = master(insts);
    // labelIndex 3, not 0: the master is the BOTTOM-left hole of a 3x2 grid,
    // and a caption list is written top row first.
    expect(m).toEqual({ dx: 0, dy: 0, drot: 0, isMaster: true, labelIndex: 3 });
  });

  it('spaces instances by center-to-center pitch', () => {
    const insts = arrayInstances(cfg({ mode: 'grid', cols: 2, rows: 2, pitchX: 10, pitchY: 8 }));
    const offsets = insts.map((i) => [i.dx, i.dy]);
    expect(offsets).toContainEqual([10, 0]);
    expect(offsets).toContainEqual([0, 8]);
    expect(offsets).toContainEqual([10, 8]);
  });
});

describe('staggered mode', () => {
  it('offsets odd rows by half the X pitch', () => {
    const insts = arrayInstances(
      cfg({ mode: 'staggered', cols: 2, rows: 2, pitchX: 10, pitchY: 8 })
    );
    // Row 0: x = 0, 10. Row 1: x = 5, 15.
    const row1 = insts.filter((i) => i.dy === 8).map((i) => i.dx);
    expect(row1).toEqual([5, 15]);
  });
});

describe('radial mode', () => {
  it('places `count` instances with the master at index 0', () => {
    const insts = arrayInstances(cfg({ mode: 'radial', count: 4, radius: 20, startAngle: 0 }));
    expect(insts).toHaveLength(4);
    expect(master(insts)).toEqual({ dx: 0, dy: 0, drot: 0, isMaster: true, labelIndex: 0 });
  });

  it('rotates instances to face center when enabled', () => {
    const insts = arrayInstances(cfg({ mode: 'radial', count: 4, rotateToCenter: true }));
    expect(insts.map((i) => i.drot)).toEqual([0, 90, 180, 270]);
  });

  it('keeps a fixed orientation when rotate-to-center is off', () => {
    const insts = arrayInstances(cfg({ mode: 'radial', count: 4, rotateToCenter: false }));
    expect(insts.every((i) => i.drot === 0)).toBe(true);
  });

  it('forms a closed ring (last instance returns near the master)', () => {
    const insts = arrayInstances(cfg({ mode: 'radial', count: 6, radius: 20, startAngle: 0 }));
    // All instance centers lie on a circle of radius 20 about the ring center.
    const center = { x: insts[0].dx - 20, y: insts[0].dy };
    for (const i of insts) {
      const r = Math.hypot(i.dx - center.x, i.dy - center.y);
      expect(r).toBeCloseTo(20, 4);
    }
  });
});

describe('arrayInstanceCount', () => {
  it('matches the produced instance count', () => {
    const c = cfg({ mode: 'grid', cols: 4, rows: 3 });
    expect(arrayInstanceCount(c)).toBe(arrayInstances(c).length);
  });

  it('caps runaway counts', () => {
    expect(arrayInstanceCount(cfg({ mode: 'grid', cols: 50, rows: 50 }))).toBe(400);
    expect(arrayInstances(cfg({ mode: 'grid', cols: 50, rows: 50 }))).toHaveLength(400);
  });
});

describe('expandCutoutArray', () => {
  const master = (over: Partial<Cutout> = {}): Cutout => ({
    id: 'm',
    shape: 'circle',
    x: 10,
    y: 10,
    width: 8,
    depth: 8,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...over,
  });

  it('returns the cutout unchanged when there is no array', () => {
    const c = master();
    expect(expandCutoutArray(c)).toEqual([c]);
  });

  it('expands a grid into positioned clones with the array stripped', () => {
    const c = master({ array: cfg({ mode: 'grid', cols: 2, rows: 1, pitchX: 10, pitchY: 10 }) });
    const out = expandCutoutArray(c);
    expect(out).toHaveLength(2);
    expect(out.every((o) => o.array === undefined)).toBe(true);
    // Master keeps its x; second instance shifts by pitchX.
    expect(out[0].x).toBe(10);
    expect(out[1].x).toBe(20);
  });

  it('applies per-instance rotation for a rotate-to-center radial', () => {
    const c = master({
      rotation: 0,
      array: cfg({ mode: 'radial', count: 4, radius: 20, rotateToCenter: true }),
    });
    const out = expandCutoutArray(c);
    expect(out.map((o) => o.rotation)).toEqual([0, 90, 180, 270]);
  });

  // A path cutout stores absolute vertices; shifting only x/y leaves every
  // instance's path at the master's location, so the editor renders them all
  // stacked on the master (and flattening bakes that collapse in). The path
  // must translate by the same per-instance offset as x/y.
  it('translates path vertices for non-master instances so the path follows the instance', () => {
    const path = [
      { x: 10, y: 10, handleIn: null, handleOut: { dx: 2, dy: 0 }, symmetric: true },
      { x: 20, y: 10, handleIn: null, handleOut: null, symmetric: true },
      { x: 15, y: 20, handleIn: null, handleOut: null, symmetric: true },
    ];
    const c = master({
      shape: 'path',
      x: 10,
      y: 10,
      width: 10,
      depth: 10,
      path,
      array: cfg({ mode: 'grid', cols: 2, rows: 2, pitchX: 30, pitchY: 30 }),
    });
    // Instance order is row-major: [master, +x, +y, +x+y].
    const out = expandCutoutArray(c);

    // Instance 1 (col 1, row 0) shifts +30 in x; its path must shift with it.
    expect(out[1].x).toBe(40);
    expect(out[1].path?.map((p) => [p.x, p.y])).toEqual([
      [40, 10],
      [50, 10],
      [45, 20],
    ]);
    // Instance 2 (col 0, row 1) shifts +30 in y — exercises the Y-axis branch.
    expect(out[2].y).toBe(40);
    expect(out[2].path?.map((p) => [p.x, p.y])).toEqual([
      [10, 40],
      [20, 40],
      [15, 50],
    ]);
    // Relative bezier handles are unchanged by translation.
    expect(out[1].path?.[0].handleOut).toEqual({ dx: 2, dy: 0 });
    expect(out[2].path?.[0].handleOut).toEqual({ dx: 2, dy: 0 });
    // Master instance keeps the original vertices.
    expect(out[0].path?.map((p) => [p.x, p.y])).toEqual([
      [10, 10],
      [20, 10],
      [15, 20],
    ]);
  });
});

describe('defaultArrayConfig', () => {
  it('leaves a gap so default instances do not overlap', () => {
    const c = defaultArrayConfig(15, 10);
    expect(c.pitchX).toBeGreaterThan(15);
    expect(c.pitchY).toBeGreaterThan(10);
    expect(c.mode).toBe('grid');
  });
});

describe('arrayFieldBounds', () => {
  const cut = (overrides: Partial<Cutout> = {}): Cutout => ({
    id: 'm',
    shape: 'circle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...overrides,
  });

  it('caps columns to what fits the bin at the current pitch', () => {
    // 10mm master at x=0 in a 60mm bin, 12mm pitch: 1 + floor((60-10)/12) = 5.
    const b = arrayFieldBounds(cut(), 60, 300, cfg({ pitchX: 12, cols: 3 }));
    expect(b.maxCols).toBe(5);
  });

  it('caps pitch to what keeps the current columns inside the bin', () => {
    // 4 cols, 10mm master at x=0 in 100mm bin: span over 3 gaps ⇒ (100-10)/3 = 30mm.
    const b = arrayFieldBounds(cut(), 100, 300, cfg({ cols: 4, pitchX: 12 }));
    expect(b.maxPitchX).toBe(30);
  });

  it('caps radius to what keeps each copy of the ring inside the bin', () => {
    // The master is the first copy, at startAngle 0, so the ring grows toward -x by a diameter.
    const radial = cfg({ mode: 'radial', count: 4 });
    const right = arrayFieldBounds(cut({ x: 75, y: 35 }), 120, 80, radial);
    expect(right.maxRadius).toBe(35);
    const left = arrayFieldBounds(cut({ x: 10, y: 35 }), 120, 80, radial);
    expect(left.maxRadius).toBe(5);
    const up = arrayFieldBounds(cut({ x: 10, y: 60 }), 120, 80, { ...radial, startAngle: 90 });
    expect(up.maxRadius).toBe(10);
    const back = arrayFieldBounds(cut({ x: 40, y: 30 }), 120, 80, { ...radial, startAngle: 180 });
    expect(back.maxRadius).toBe(30);
  });

  it.each([3, 4, 6, 7, 12])('keeps a ring of %i at the largest radius inside the bin', (count) => {
    for (const startAngle of [0, 45, 90, 200, 359]) {
      const at = cut({ x: 40, y: 30 });
      const config = cfg({ mode: 'radial', count, startAngle });
      const radius = arrayFieldBounds(at, 120, 80, config).maxRadius;
      for (const copy of expandCutoutArray({ ...at, array: { ...config, radius } })) {
        expect(copy.x).toBeGreaterThanOrEqual(-1e-9);
        expect(copy.y).toBeGreaterThanOrEqual(-1e-9);
        expect(copy.x + copy.width).toBeLessThanOrEqual(120 + 1e-9);
        expect(copy.y + copy.depth).toBeLessThanOrEqual(80 + 1e-9);
      }
    }
  });

  it('does not apply the stagger offset when there is only one row', () => {
    // rows=1 ⇒ no odd row to shift, so staggered cols/pitch match a plain grid.
    const staggered = arrayFieldBounds(
      cut(),
      60,
      300,
      cfg({ mode: 'staggered', rows: 1, cols: 3, pitchX: 12 })
    );
    const grid = arrayFieldBounds(
      cut(),
      60,
      300,
      cfg({ mode: 'grid', rows: 1, cols: 3, pitchX: 12 })
    );
    expect(staggered.maxCols).toBe(grid.maxCols);
    expect(staggered.maxPitchX).toBe(grid.maxPitchX);
  });

  it('never drops a field below its minimum even when the master fills the bin', () => {
    const b = arrayFieldBounds(cut({ x: 0, width: 50 }), 50, 50, cfg({ pitchX: 12 }));
    expect(b.maxCols).toBe(1);
    expect(b.maxPitchX).toBeGreaterThanOrEqual(1);
    expect(b.maxRadius).toBeGreaterThanOrEqual(1);
  });

  it('honors the global instance cap given the other axis count', () => {
    // 80 rows × maxCols ≤ 400 ⇒ maxCols ≤ 5, even though spatially more would fit.
    const b = arrayFieldBounds(cut({ width: 1 }), 10_000, 10_000, cfg({ rows: 80, pitchX: 2 }));
    expect(b.maxCols).toBeLessThanOrEqual(5);
  });

  it('does not floor the pitch on the master box — overlap is allowed', () => {
    // Deliberate overlap makes neighbouring cuts merge into one opening, which
    // is a real thing to ask for, so the editor warns rather than clamps.
    const b = arrayFieldBounds(cut({ width: 15, depth: 10 }), 200, 200, cfg());
    expect(b.minPitchX).toBe(1);
    expect(b.minPitchY).toBe(1);
  });

  it('reports where overlap begins on each axis', () => {
    const b = arrayFieldBounds(cut({ width: 15, depth: 10 }), 200, 200, cfg({ cols: 3, rows: 2 }));
    expect(b.clearPitchX).toBe(15);
    expect(b.clearPitchY).toBe(10);
  });

  it('has no clear pitch to report on an axis with one instance', () => {
    const b = arrayFieldBounds(cut({ width: 15, depth: 10 }), 200, 200, cfg({ cols: 1, rows: 1 }));
    expect(b.clearPitchX).toBe(1);
    expect(b.clearPitchY).toBe(1);
  });

  it('drops the Y clear pitch once a stagger separates the rows in X', () => {
    // The reported case: rows half a pitch apart in X already miss each other,
    // so they may nest arbitrarily close in Y. A per-axis floor read off the
    // master's own box is what made that impossible.
    const master = cut({ width: 10, depth: 10 });
    const nested = cfg({ mode: 'staggered', cols: 3, rows: 3, pitchX: 20, pitchY: 4 });
    expect(arrayFieldBounds(master, 200, 200, nested).clearPitchY).toBe(1);

    // Same array without the stagger: the rows sit directly above each other.
    expect(arrayFieldBounds(master, 200, 200, { ...nested, mode: 'grid' }).clearPitchY).toBe(10);
  });

  it('clear pitch is independent of bin size', () => {
    const small = arrayFieldBounds(cut({ width: 15, depth: 10 }), 100, 100, cfg({ rows: 2 }));
    const large = arrayFieldBounds(cut({ width: 15, depth: 10 }), 10_000, 10_000, cfg({ rows: 2 }));
    expect(small.clearPitchX).toBe(large.clearPitchX);
    expect(small.clearPitchY).toBe(large.clearPitchY);
  });
});

describe('arrayInstancesOverlap', () => {
  const master = (w = 10, d = 10): Pick<Cutout, 'width' | 'depth'> => ({ width: w, depth: d });
  const base = {
    mode: 'grid' as const,
    cols: 3,
    rows: 3,
    pitchX: 20,
    pitchY: 20,
    count: 6,
    radius: 20,
    startAngle: 0,
    rotateToCenter: false,
  };

  it('is false for a comfortably spaced grid', () => {
    expect(arrayInstancesOverlap(master(), base)).toBe(false);
  });

  it('treats edge-to-edge as clear, not as overlap', () => {
    // Flush neighbours share a boundary and still cut two openings. The
    // threshold is where they start eating into each other.
    expect(arrayInstancesOverlap(master(), { ...base, pitchX: 10, pitchY: 10 })).toBe(false);
    expect(arrayInstancesOverlap(master(), { ...base, pitchX: 9.99, pitchY: 10 })).toBe(true);
  });

  it('is true when neighbouring columns run into each other', () => {
    expect(arrayInstancesOverlap(master(), { ...base, pitchX: 6 })).toBe(true);
  });

  it('is true when neighbouring rows run into each other', () => {
    expect(arrayInstancesOverlap(master(), { ...base, pitchY: 6 })).toBe(true);
  });

  it('needs BOTH axes to overlap, so a single row or column never does', () => {
    expect(arrayInstancesOverlap(master(), { ...base, rows: 1, pitchY: 1 })).toBe(false);
    expect(arrayInstancesOverlap(master(), { ...base, cols: 1, pitchX: 1 })).toBe(false);
  });

  it('lets a staggered array nest into the row below', () => {
    // pitchX/2 = 10 clears the 10mm master, so a 4mm row pitch still misses.
    const nested = { ...base, mode: 'staggered' as const, pitchX: 20, pitchY: 4 };
    expect(arrayInstancesOverlap(master(), nested)).toBe(false);
    // The same spacing without the stagger does overlap.
    expect(arrayInstancesOverlap(master(), { ...nested, mode: 'grid' as const })).toBe(true);
    // And a stagger too narrow to clear the master still overlaps.
    expect(arrayInstancesOverlap(master(), { ...nested, pitchX: 12 })).toBe(true);
  });

  it('never reports overlap for a radial ring', () => {
    expect(arrayInstancesOverlap(master(), { ...base, mode: 'radial', radius: 1 })).toBe(false);
  });
});

describe('fillBinCounts', () => {
  const cut = (overrides: Partial<Cutout> = {}): Cutout => ({
    id: 'm',
    shape: 'circle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...overrides,
  });
  const master = (overrides: Partial<Cutout> = {}) => cut({ width: 10, depth: 10, ...overrides });

  it('fills to the far edge at the current pitch', () => {
    // Master 10mm at x=0 in a 100mm bin, 20mm pitch: 1 + floor(90/20) = 5.
    expect(fillBinCounts(master(), 100, 100, cfg({ pitchX: 20, pitchY: 20 }))).toEqual({
      cols: 5,
      rows: 5,
    });
  });

  it("treats the master's position as the leading margin", () => {
    // At x=20 there is 70mm of room left, so one fewer column fits. The gap
    // before the master is the margin the user set by placing it.
    expect(fillBinCounts(master({ x: 20 }), 100, 100, cfg({ pitchX: 20, pitchY: 20 }))).toEqual({
      cols: 4,
      rows: 5,
    });
  });

  it('counts columns against the rows the fill will produce, not the current one', () => {
    // A staggered array only pays the half-pitch X offset once it has a second
    // row. Counting columns against the single row it starts on fits one too
    // many: at a 21mm pitch the 5th instance of an odd row would reach 104.5mm
    // in a 100mm bin.
    const staggered = cfg({ mode: 'staggered', cols: 1, rows: 1, pitchX: 21, pitchY: 20 });
    const filled = fillBinCounts(master(), 100, 100, staggered);
    expect(filled.rows).toBe(5);
    expect(filled.cols).toBe(4);

    // And what it produced actually fits: re-asking the bounds agrees.
    const bounds = arrayFieldBounds(master(), 100, 100, { ...staggered, ...filled });
    expect(filled.cols).toBeLessThanOrEqual(bounds.maxCols);
    expect(filled.rows).toBeLessThanOrEqual(bounds.maxRows);
  });

  it('never exceeds the instance cap, and spends it on whole rows', () => {
    const dense = fillBinCounts(
      cut({ width: 1, depth: 1 }),
      10_000,
      10_000,
      cfg({ pitchX: 2, pitchY: 2 })
    );
    expect(dense.cols * dense.rows).toBeLessThanOrEqual(400);
    expect(dense.cols).toBeLessThanOrEqual(50);
    expect(dense.rows).toBeLessThanOrEqual(50);
  });

  it('returns a single instance when nothing else fits', () => {
    expect(
      fillBinCounts(cut({ width: 40, depth: 40 }), 50, 50, cfg({ pitchX: 45, pitchY: 45 }))
    ).toEqual({ cols: 1, rows: 1 });
  });

  it('agrees with the field bounds it will be clamped by', () => {
    // Whatever the fill produces has to survive the editor's own clamping, or
    // pressing the button would visibly undo part of itself.
    const config = cfg({ pitchX: 17, pitchY: 13 });
    const filled = fillBinCounts(master({ x: 3, y: 7 }), 137, 111, config);
    const bounds = arrayFieldBounds(master({ x: 3, y: 7 }), 137, 111, { ...config, ...filled });
    expect(filled.cols).toBeLessThanOrEqual(bounds.maxCols);
    expect(filled.rows).toBeLessThanOrEqual(bounds.maxRows);
  });
});

describe('per-instance captions', () => {
  const cut = (overrides: Partial<Cutout> = {}): Cutout => ({
    id: 'm',
    shape: 'circle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: 'Bit',
    groupId: null,
    ...overrides,
  });

  it('reads a grid list top row first, left to right', () => {
    // A 3x1 row is unambiguous; a 2x2 is where reading order and emission
    // order disagree, so the corners are what this pins down.
    const labels = ['TL', 'TR', 'BL', 'BR'];
    const insts = expandCutoutArray(
      cut({ array: cfg({ cols: 2, rows: 2, pitchX: 20, pitchY: 20, labels }) })
    );
    const at = (dx: number, dy: number) => insts.find((i) => i.x === dx && i.y === dy)?.label;
    expect(at(0, 20)).toBe('TL');
    expect(at(20, 20)).toBe('TR');
    expect(at(0, 0)).toBe('BL');
    expect(at(20, 0)).toBe('BR');
  });

  it('walks a radial list around the ring from the master', () => {
    const insts = expandCutoutArray(
      cut({ array: cfg({ mode: 'radial', count: 3, labels: ['one', 'two', 'three'] }) })
    );
    expect(insts.map((i) => i.label)).toEqual(['one', 'two', 'three']);
  });

  it("falls back to the master's label past the end of a short list", () => {
    const insts = expandCutoutArray(cut({ array: cfg({ cols: 3, rows: 1, labels: ['Upcut'] }) }));
    expect(insts.map((i) => i.label)).toEqual(['Upcut', 'Bit', 'Bit']);
  });

  it('honours a blank written INSIDE the list as a bare hole', () => {
    // The asymmetry with the case above is deliberate: an empty slot the user
    // typed is a decision, an unwritten one is unfinished work.
    const insts = expandCutoutArray(
      cut({ array: cfg({ cols: 3, rows: 1, labels: ['Upcut', '', 'Flush'] }) })
    );
    expect(insts.map((i) => i.label)).toEqual(['Upcut', '', 'Flush']);
  });

  it("leaves every instance on the master's label when there is no list", () => {
    const insts = expandCutoutArray(cut({ array: cfg({ cols: 2, rows: 1 }) }));
    expect(insts.map((i) => i.label)).toEqual(['Bit', 'Bit']);
  });

  it('keeps extra captions when the array shrinks, so they survive a resize', () => {
    const labels = ['a', 'b', 'c', 'd'];
    const shrunk = cfg({ cols: 2, rows: 1, labels });
    expect(arrayLabelCounts(shrunk)).toEqual({ labels: 4, copies: 2 });
    // Growing back finds them still there.
    expect(
      expandCutoutArray(cut({ array: cfg({ cols: 4, rows: 1, labels }) })).map((i) => i.label)
    ).toEqual(['a', 'b', 'c', 'd']);
  });

  it('does not count trailing blanks as supplied captions', () => {
    expect(arrayLabelCounts(cfg({ cols: 3, rows: 1, labels: ['a', 'b', ''] }))).toEqual({
      labels: 2,
      copies: 3,
    });
  });

  it('captions only the master until a list exists, so stored designs are unchanged', () => {
    const noList = cut({ array: cfg({ cols: 3, rows: 1 }) });
    expect(labelledInstances(noList)).toHaveLength(1);
    expect(
      labelledInstances({ ...noList, array: cfg({ cols: 3, rows: 1, labels: [] }) })
    ).toHaveLength(3);
  });
});

describe('groupRepeatConfig', () => {
  const cut = (over: Partial<Cutout> = {}): Cutout => ({
    id: 'm',
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: 'g1',
    ...over,
  });

  it('returns the shared repeat when every member agrees', () => {
    const array = cfg({ cols: 3, rows: 1 });
    expect(groupRepeatConfig([cut({ array }), cut({ id: 'b', array })])?.cols).toBe(3);
  });

  it('lets a member with no repeat adopt its siblings', () => {
    // Shipped versions produce this: repeating a loose cutout and THEN grouping
    // it left the config on that member alone, and such a board has always been
    // cut with every copy.
    expect(groupRepeatConfig([cut({ array: cfg({ cols: 3 }) }), cut({ id: 'b' })])?.cols).toBe(3);
  });

  it('declines when the members disagree about placement', () => {
    expect(
      groupRepeatConfig([
        cut({ array: cfg({ cols: 3 }) }),
        cut({ id: 'b', array: cfg({ cols: 4 }) }),
      ])
    ).toBeUndefined();
  });

  it('ignores a label difference, which cannot move a copy', () => {
    const a = cfg({ labels: ['x'] });
    const b = cfg({ labels: ['y', 'z'] });
    expect(groupRepeatConfig([cut({ array: a }), cut({ id: 'b', array: b })])).toBeDefined();
  });

  it('ignores fields the active mode never places with', () => {
    // The config is flat, so a grid carries a remembered `radius` it does not
    // cut with. Two members differing only there run the same pattern.
    const a = cfg({ mode: 'grid', cols: 3, radius: 10, startAngle: 0 });
    const b = cfg({ mode: 'grid', cols: 3, radius: 99, startAngle: 180 });
    expect(groupRepeatConfig([cut({ array: a }), cut({ id: 'b', array: b })])?.cols).toBe(3);
  });

  it('still declines when a field the mode DOES place with differs', () => {
    const a = cfg({ mode: 'radial', count: 4, radius: 10 });
    const b = cfg({ mode: 'radial', count: 4, radius: 40 });
    expect(groupRepeatConfig([cut({ array: a }), cut({ id: 'b', array: b })])).toBeUndefined();
  });

  it('declines when the modes themselves differ', () => {
    expect(
      groupRepeatConfig([
        cut({ array: cfg({ mode: 'grid' }) }),
        cut({ id: 'b', array: cfg({ mode: 'radial' }) }),
      ])
    ).toBeUndefined();
  });

  it('declines for a group with no repeat at all', () => {
    expect(groupRepeatConfig([cut(), cut({ id: 'b' })])).toBeUndefined();
  });
});

describe('isCopyOf', () => {
  it('matches the cutout and its repeat copies only', () => {
    expect(isCopyOf('slot', 'slot')).toBe(true);
    expect(isCopyOf(arrayCopyId('slot', 3), 'slot')).toBe(true);
    expect(isCopyOf('slot2', 'slot')).toBe(false);
    expect(isCopyOf(arrayCopyId('slot2', 0), 'slot')).toBe(false);
  });
});

describe('expandCutoutGroup', () => {
  const cut = (over: Partial<Cutout> = {}): Cutout => ({
    id: 'm',
    shape: 'rectangle',
    x: 0,
    y: 0,
    width: 10,
    depth: 10,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: 'g1',
    ...over,
  });

  it('yields one member set per copy, each holding the whole group', () => {
    const array = cfg({ cols: 3, rows: 1, pitchX: 30 });
    const copies = expandCutoutGroup([cut({ array }), cut({ id: 'b', x: 12, array })]);
    expect(copies).toHaveLength(3);
    expect(copies.every((c) => c.length === 2)).toBe(true);
    // Members keep their relative offset in every copy.
    for (const [a, b] of copies) expect(b.x - a.x).toBe(12);
  });

  it('yields one copy for a group with no repeat', () => {
    expect(expandCutoutGroup([cut(), cut({ id: 'b' })])).toHaveLength(1);
  });

  it("expands a member with no repeat on the group's, so a legacy group draws every copy", () => {
    const copies = expandCutoutGroup([
      cut({ array: cfg({ cols: 3, rows: 1, pitchX: 30 }) }),
      cut({ id: 'b', x: 12 }),
    ]);
    expect(copies).toHaveLength(3);
    for (const [a, b] of copies) expect(b.x - a.x).toBe(12);
  });

  it('yields one copy when the members ask for different patterns', () => {
    const copies = expandCutoutGroup([
      cut({ array: cfg({ cols: 3 }) }),
      cut({ id: 'b', array: cfg({ cols: 4 }) }),
    ]);
    expect(copies).toHaveLength(1);
  });
});
