import { describe, expect, it } from 'vitest';
import { CELL, fitLabel, fitLines, labelColor, planMapView } from './planMapView';
import type { PlanMapSource } from './planMapView';

const plan = (width: number, depth: number): PlanMapSource => ({
  grid: { width, depth },
  bins: [
    { label: 'Tray', x: 0, y: 0, width: 1, depth: 1, layer: 2, color: '#fbbf24' },
    { label: 'M3 screws', x: 0, y: 0, width: 1, depth: 1, layer: 1, color: '#334155' },
  ],
});

const pair = (depth: number): PlanMapSource => ({
  grid: { width: 4, depth },
  bins: ['Tape measure', 'Tape'].map((label, i) => ({
    label,
    x: 2 * i,
    y: 0,
    width: 2,
    depth,
    layer: 1,
    color: '#fbbf24',
  })),
});

const texts = (source: PlanMapSource): string[][] =>
  planMapView(source).bins.map((bin) => bin.lines.map((line) => line.text));

describe('the plan map view', () => {
  it('draws a line on each whole unit, counted from the front-left corner', () => {
    const map = planMapView(plan(2.5, 2.5));
    expect(map.columns).toEqual([CELL, 2 * CELL]);
    expect(map.rows).toEqual([1.5 * CELL, 0.5 * CELL]);
    expect(planMapView(plan(3, 2)).columns).toEqual([CELL, 2 * CELL]);
  });

  it('puts the half column on the left and the half row at the front, as the layout editor does', () => {
    const half = {
      ...plan(2.5, 2.5).grid,
      fractionalEdgeX: 'start',
      fractionalEdgeY: 'start',
    } as const;
    const map = planMapView({ ...plan(2.5, 2.5), grid: half });
    expect(map.columns).toEqual([0.5 * CELL, 1.5 * CELL]);
    expect(map.rows).toEqual([2 * CELL, CELL]);
    const whole = {
      width: 3,
      depth: 2,
      fractionalEdgeX: 'start',
      fractionalEdgeY: 'start',
    } as const;
    expect(planMapView({ ...plan(3, 2), grid: whole }).columns).toEqual([CELL, 2 * CELL]);
  });

  it('puts a bin at the front on the bottom row, and upper layers last', () => {
    const map = planMapView(plan(2, 2));
    expect(map.bins.map((bin) => [bin.key, bin.upper, bin.y])).toEqual([
      [1, false, CELL],
      [0, true, CELL],
    ]);
    expect(map.bins[0]?.lines).toEqual([{ text: 'M3', y: 1.5 * CELL }]);
  });

  it('writes a long label on two lines in a bin that is deep enough for them', () => {
    expect(texts(pair(2))).toEqual([['Tape', 'measure'], ['Tape']]);
    expect(planMapView(pair(2)).bins[0]?.lines.map((line) => line.y)).toEqual([CELL - 5, CELL + 5]);
  });

  it('gives two bins with different names different texts', () => {
    expect(texts(pair(1))).toEqual([['Tape meas…'], ['Tape']]);
  });

  it('drops a line that the renderer cannot draw, and puts the others in the middle', () => {
    const source: PlanMapSource = {
      grid: { width: 2, depth: 2 },
      bins: [{ ...pair(2).bins[0], label: 'Tape measure ねじ' }],
    };
    const [bin] = planMapView(source, (line) => !line.includes('ねじ')).bins;
    expect(bin.lines).toEqual([{ text: 'Tape', y: CELL }]);
    expect(texts(source)).toEqual([['Tape', 'measure ねじ']]);
  });

  it('breaks a label at its spaces, and keeps one line when a word is too long', () => {
    expect(fitLines('Tape measure', 10, 2)).toEqual(['Tape', 'measure']);
    expect(fitLines('AA and AAA batteries', 10, 2)).toEqual(['AA and AAA', 'batteries']);
    expect(fitLines('One two three', 5, 2)).toEqual(['One']);
    expect(fitLines('Small screwdrivers', 10, 2)).toEqual(['Small']);
    expect(fitLines('Tape measure', 10, 1)).toEqual(['Tape']);
    expect(fitLines('Long', 1, 2)).toEqual([]);
  });

  it('picks the label color with the higher contrast on each fill', () => {
    expect(labelColor('#334155')).toBe('#ffffff');
    expect(labelColor('#fbbf24')).toBe('#1b1b1f');
    expect(labelColor('#94a3b8')).toBe('#1b1b1f');
    expect(labelColor('red')).toBe('#1b1b1f');
  });

  it('keeps the first word of a label that does not fit', () => {
    expect(fitLabel('M3 screws', 3)).toBe('M3');
    expect(fitLabel('Measuring', 4)).toBe('Mea…');
    expect(fitLabel('Long', 1)).toBe('');
  });

  it('draws no bin for an empty drawer', () => {
    expect(planMapView({ grid: { width: 12, depth: 10.5 }, bins: [] }).bins).toEqual([]);
  });
});

describe('a custom shape on the plan map', () => {
  // A 2x2 L: its back-right 1x1 unit is empty.
  const cellMask = {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
  };
  const map = planMapView({
    grid: { width: 3, depth: 2 },
    bins: [
      { label: 'L', x: 1, y: 0, width: 2, depth: 2, layer: 1, color: '#3b82f6', cellMask },
      { label: 'Box', x: 0, y: 0, width: 1, depth: 1, layer: 1, color: '#22c55e' },
    ],
  });
  const [shaped, box] = map.bins;

  it('outlines the shape in map units, with the back at the top', () => {
    const corners = [...(shaped.shape ?? '').matchAll(/[ML](\S+) (\S+)/g)].map(
      ([, x, y]) => `${Number(x) / CELL},${Number(y) / CELL}`
    );
    expect(new Set(corners)).toEqual(new Set(['1,0', '2,0', '2,1', '3,1', '3,2', '1,2']));
    expect(box.shape).toBeUndefined();
  });

  it('centres the label in the largest rectangle of the shape', () => {
    expect(box.cx).toBe(box.x + box.w / 2);
    expect([shaped.cx, shaped.lines[0]?.y]).toEqual([2 * CELL, 1.5 * CELL]);
  });
});
