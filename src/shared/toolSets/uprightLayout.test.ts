import { describe, expect, it } from 'vitest';
import type { Cutout } from '@/shared/types/bin';
import type { DriveSocketSpec, ToolSetPart, ToolSetSpec } from '@/shared/types/toolSet';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { familyOf, setLimitOnBed, TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import {
  generateToolSet,
  TOOL_SET_ENTRY_MM,
  TOOL_SET_WALL_MM,
} from '@/shared/toolSets/generateToolSet';
import type { BinCost, Size } from './uprightLayout';

const base: ToolSetSpec = {
  family: 'roundCell',
  units: 'metric',
  sizes: [],
  style: 'flat',
  clearanceMm: 0.4,
  labelSizeMm: 5,
  fingerChannel: false,
};

const holds =
  (room: Size): BinCost =>
  (set) =>
    set.width <= room.width && set.depth <= room.depth ? 0 : 1;

const cells = (counts: Record<string, number>): ToolSetSpec => ({
  ...base,
  sizes: Object.entries(counts).flatMap(([key, n]) => Array.from({ length: n }, () => key)),
});

const make = (spec: ToolSetSpec, extra: { maxWidthMm?: number; binCost?: BinCost } = {}) => {
  const set = generateToolSet(spec, familyOf(spec), {
    setId: 'set',
    idFor: (part: ToolSetPart) => part,
    names: { pocket: (size) => `${size} name`, channel: 'Channel' },
    ...extra,
  });
  if (!set) throw new Error('expected a set');
  return set;
};

const holesOf = (cutouts: readonly Cutout[]) =>
  cutouts.filter((c) => c.shape === 'circle').flatMap(expandCutoutArray);
const labelsOf = (cutouts: readonly Cutout[]) => cutouts.filter((c) => c.shape === 'text');

describe('round cells', () => {
  it('cuts one hole for each cell at the diameter of its size', () => {
    const { cutouts } = make(cells({ AAA: 7, AA: 24, C: 2, D: 1 }));
    const count = (mm: number) => holesOf(cutouts).filter((c) => c.width === mm).length;
    expect([count(10.5), count(14.5), count(26.2), count(34.2)]).toEqual([7, 24, 2, 1]);
  });

  it('gives each part its own name in the set, and the cells of one size one label', () => {
    const { cutouts } = make(cells({ AAA: 7, AA: 5 }));
    const parts = cutouts.map((c) => c.toolSetPart);
    expect(new Set(parts).size).toBe(parts.length);
    expect(labelsOf(cutouts).map((c) => c.label)).toEqual(['AAA', 'AA']);
  });

  it('fits a large order on the bed with no hole left out', () => {
    const maxWidthMm = setLimitOnBed(180);
    const set = make(cells({ AAA: 40, AA: 60 }), { maxWidthMm });
    expect(holesOf(set.cutouts)).toHaveLength(100);
    expect(set.width).toBeLessThanOrEqual(maxWidthMm);
  });

  it('takes the layout that fits the open bin over the smallest one', () => {
    const spec = cells({ AAA: 12 });
    const long = { width: 32, depth: 160 };
    expect(make(spec).width).toBeGreaterThan(long.width);
    const set = make({ ...spec, labelSizeMm: 0 }, { binCost: holds(long) });
    expect(set.width).toBeLessThanOrEqual(long.width);
    expect(set.depth).toBeLessThanOrEqual(long.depth);
  });

  it('uses the depth that the open bin has before it makes the bin wider', () => {
    const spec = cells({ AAA: 8, AA: 8 });
    const [oneUnit, threeUnits] = [36, 120];
    expect(make(spec).depth).toBeLessThan(oneUnit);
    expect(make(spec, { binCost: holds({ width: 75, depth: 75 }) }).width).toBeLessThan(threeUnits);
  });
});

describe('drill bits', () => {
  it('fills its rows, with no size alone in a row of its own', () => {
    const sizes = [...(TOOL_FAMILIES.drillBit.presets.metric.at(0) ?? [])];
    const { cutouts } = make({ ...base, family: 'drillBit', sizes });
    const rows = new Map<number, number>();
    for (const { y } of labelsOf(cutouts)) rows.set(y, (rows.get(y) ?? 0) + 1);
    expect([...rows.values()]).toEqual([5, 5, 5, 4]);
  });

  it.each(['metric', 'sae'] as const)('labels every hole of each %s set on the top', (units) => {
    for (const sizes of TOOL_FAMILIES.drillBit.presets[units]) {
      const { cutouts } = make({ ...base, family: 'drillBit', units, sizes: [...sizes] });
      expect(holesOf(cutouts)).toHaveLength(sizes.length);
      expect(labelsOf(cutouts).map((c) => c.label)).toEqual(sizes);
      expect(cutouts.some((c) => c.shape === 'circle' && c.engraveLabel === true)).toBe(false);
    }
  });

  it('puts each label in front of its own hole, nearer than any other hole', () => {
    const sizes = [...(TOOL_FAMILIES.drillBit.presets.sae.at(-1) ?? [])];
    const { cutouts } = make({ ...base, family: 'drillBit', units: 'sae', sizes });
    const holes = holesOf(cutouts);
    for (const label of labelsOf(cutouts)) {
      const cx = label.x + label.width / 2;
      const cy = label.y + label.depth / 2;
      const gap = (h: Cutout) =>
        Math.hypot(h.x + h.width / 2 - cx, h.y + h.depth / 2 - cy) - h.width / 2;
      const nearest = [...holes].sort((a, b) => gap(a) - gap(b))[0];
      expect(nearest.name).toBe(`${label.label} name`);
      expect(nearest.y).toBeGreaterThan(cy);
    }
  });

  it('follows the bit: whole and half millimetres, and 64ths of an inch', () => {
    const bits = TOOL_FAMILIES.drillBit.table;
    expect(bits.metric.find((b) => b.key === '5.5')?.diameterMm).toBe(5.5);
    expect(bits.sae.find((b) => b.key === '1/4')?.diameterMm).toBe(6.35);
    expect(bits.sae.find((b) => b.key === '13/64')?.diameterMm).toBeCloseTo((13 * 25.4) / 64, 2);
    for (const units of ['metric', 'sae'] as const) {
      const keys = bits[units].map((b) => b.key);
      for (const preset of TOOL_FAMILIES.drillBit.presets[units]) {
        expect(keys).toEqual(expect.arrayContaining([...preset]));
      }
    }
  });
});

describe('drive sockets', () => {
  const sockets = (over: Partial<DriveSocketSpec> = {}): DriveSocketSpec => ({
    ...base,
    family: 'driveSocket',
    drive: '3/8',
    length: 'standard',
    sizes: ['8', '13', '19'],
    ...over,
  });

  it.each([
    ['1/4', 'standard', 12],
    ['3/8', 'standard', 15],
    ['1/2', 'standard', 18],
    ['1/4', 'deep', 20],
    ['3/8', 'deep', 25],
    ['1/2', 'deep', 30],
  ] as const)('cuts the holes of a %s %s set %d mm deep', (drive, length, depth) => {
    const set = make(sockets({ drive, length, sizes: ['10', '13'] }));
    expect(holesOf(set.cutouts).map((c) => c.cutDepth)).toEqual([depth, depth]);
    expect(set.deepestCutMm).toBe(depth);
  });

  it.each([
    ['1/4', 'metric', ['5-13 (10)', '4-14 (13)']],
    ['1/4', 'sae', ['3/16-9/16 (10)']],
    ['3/8', 'metric', ['10-19 (10)', '8-19 (12)']],
    ['3/8', 'sae', ['1/4-7/8 (12)']],
    ['1/2', 'metric', ['10-24 (14)']],
    ['1/2', 'sae', ['3/8-1 (11)']],
  ] as const)('offers the ready-made %s %s sets', (drive, units, sets) => {
    const { presets } = familyOf({ family: 'driveSocket', drive, length: 'standard' });
    const ranges = presets[units].map((keys) => `${keys.at(0)}-${keys.at(-1)} (${keys.length})`);
    expect(ranges).toEqual(sets);
  });

  it('takes the widths from the table of its drive and units', () => {
    const widths = (spec: DriveSocketSpec) => holesOf(make(spec).cutouts).map((c) => c.width);
    expect(widths(sockets({ sizes: ['13'] }))).toEqual([20]);
    expect(widths(sockets({ sizes: ['13'], drive: '1/4' }))).toEqual([19.1]);
    expect(widths(sockets({ sizes: ['1/2'], units: 'sae', drive: '1/2' }))).toEqual([24]);
  });

  it('cuts a measured size at its width, and the others at the width of the table', () => {
    const sizes = ['13', '14', '15', '16'];
    const { cutouts } = make(sockets({ sizes, diametersMm: { '15': 20.2 } }));
    const holes = holesOf(cutouts);
    expect(holes.map((c) => c.width)).toEqual([20, 22, 20.2, 24]);
    expect(holes.map((c) => c.clearance)).toEqual([0.4, 0.4, 0.4, 0.4]);
  });

  it.each([0, 5])('keeps the walls of widths that vary a lot, with %d mm labels', (labelSizeMm) => {
    const widths = [60, 5, 42, 7.3, 55, 5, 60, 12, 5, 33.3, 60, 6];
    const sizes = ['8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19'];
    const diametersMm = Object.fromEntries(sizes.map((size, i) => [size, widths[i]]));
    for (const maxWidthMm of [90, 246, Infinity]) {
      const set = make(sockets({ sizes, diametersMm, labelSizeMm }), { maxWidthMm });
      const holes = holesOf(set.cutouts);
      expect(holes.map((c) => c.width)).toEqual(widths);
      holes.forEach((a, i) => {
        for (const b of holes.slice(i + 1)) {
          const apart = Math.hypot(
            a.x + a.width / 2 - b.x - b.width / 2,
            a.y + a.depth / 2 - b.y - b.depth / 2
          );
          const flare = 0.4 + TOOL_SET_ENTRY_MM;
          const wall = apart - a.width / 2 - b.width / 2 - 2 * flare;
          expect(wall).toBeGreaterThanOrEqual(TOOL_SET_WALL_MM);
        }
      });
    }
  });

  it('keeps each size nearest to its own hole when the measured widths vary a lot', () => {
    const widths = [60, 5, 42, 7.3, 55, 5, 60, 12, 5, 33.3, 60, 6];
    const sizes = ['8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19'];
    const diametersMm = Object.fromEntries(sizes.map((size, i) => [size, widths[i]]));
    for (const maxWidthMm of [90, 246, Infinity]) {
      const { cutouts } = make(sockets({ sizes, diametersMm }), { maxWidthMm });
      const holes = holesOf(cutouts);
      for (const label of labelsOf(cutouts)) {
        const gap = (h: Cutout) =>
          Math.hypot(
            h.x + h.width / 2 - label.x - label.width / 2,
            h.y + h.depth / 2 - label.y - label.depth / 2
          ) -
          h.width / 2;
        const nearest = [...holes].sort((a, b) => gap(a) - gap(b))[0];
        expect(nearest.name).toBe(`${label.label} name`);
      }
    }
  });

  it('lays out an empty list of measured widths as a set with no list', () => {
    expect(make(sockets({ diametersMm: {} }))).toEqual(make(sockets()));
  });

  it('engraves each size in front of its hole', () => {
    const { cutouts } = make(sockets());
    const holes = holesOf(cutouts);
    const labels = labelsOf(cutouts);
    expect(labels.map((c) => c.label)).toEqual(['8', '13', '19']);
    labels.forEach((label, i) => {
      expect(label.y + label.depth).toBeLessThan(holes[i].y);
      expect(label.x + label.width / 2).toBeCloseTo(holes[i].x + holes[i].width / 2, 1);
    });
  });
});

it('never asks for a finger channel across standing tools', () => {
  const set = make({ ...cells({ AA: 4 }), fingerChannel: true });
  expect(set.channelDropped).toBe(false);
  expect(set.cutouts.some((c) => c.shape === 'slot')).toBe(false);
});
