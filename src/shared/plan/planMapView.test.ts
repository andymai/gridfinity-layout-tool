import { describe, expect, it } from 'vitest';
import { CELL, fitLabel, labelColor, planMapView } from './planMapView';
import type { PlanMapSource } from './planMapView';

const plan = (width: number, depth: number): PlanMapSource => ({
  grid: { width, depth },
  bins: [
    { label: 'Tray', x: 0, y: 0, width: 1, depth: 1, layer: 2, color: '#fbbf24' },
    { label: 'M3 screws', x: 0, y: 0, width: 1, depth: 1, layer: 1, color: '#334155' },
  ],
});

describe('the plan map view', () => {
  it('draws a line on each whole unit, counted from the front-left corner', () => {
    const map = planMapView(plan(2.5, 2.5));
    expect(map.columns).toEqual([CELL, 2 * CELL]);
    expect(map.rows).toEqual([1.5 * CELL, 0.5 * CELL]);
    expect(planMapView(plan(3, 2)).columns).toEqual([CELL, 2 * CELL]);
  });

  it('puts a bin at the front on the bottom row, and upper layers last', () => {
    const map = planMapView(plan(2, 2));
    expect(map.bins.map((bin) => [bin.key, bin.upper, bin.y])).toEqual([
      [1, false, CELL],
      [0, true, CELL],
    ]);
    expect(map.bins[0]?.text).toBe('M3');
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
