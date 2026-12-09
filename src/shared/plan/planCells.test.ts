import { describe, expect, it } from 'vitest';
import { binId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import type { FitRect } from '@/shared/utils/findFirstFit';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { drawerCells, flatBelow, restingLevels, roomFor } from './planCells';

const L_OUTLINE = {
  vertices: [
    { x: 0, y: 0 },
    { x: 168, y: 0 },
    { x: 168, y: 84 },
    { x: 84, y: 84 },
    { x: 84, y: 126 },
    { x: 0, y: 126 },
  ],
};

/** The scenario: a 4 x 3 drawer, 6 units high, two layers. */
function drawer(bins: Bin[], shaped = false): Layout {
  const layout = createTestLayout({
    drawer: { width: gridUnits(4), depth: gridUnits(3), height: heightUnits(6) },
    layers: [
      { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
      { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
    ],
    bins,
  });
  return shaped ? { ...layout, drawer: { ...layout.drawer, outline: L_OUTLINE } } : layout;
}

const base = createTestBin({
  id: binId('base'),
  layerId: layerId('layer1'),
  width: gridUnits(2),
  depth: gridUnits(2),
  height: heightUnits(3),
});

function rect(x: number, y: number, width: number, depth: number): FitRect {
  return { x: gridUnits(x), y: gridUnits(y), width: gridUnits(width), depth: gridUnits(depth) };
}

function levelsOn(layout: Layout, layer: number, step: number): Float64Array {
  return restingLevels(layout, layer, step, drawerCells(layout, step));
}

describe('drawerCells', () => {
  it('gives one free cell per step of a plain drawer', () => {
    const layout = drawer([]);
    const whole = drawerCells(layout, 1);
    const half = drawerCells(layout, 0.5);
    expect(whole).toHaveLength(12);
    expect(half).toHaveLength(48);
    expect([...whole].every((c) => c === 0)).toBe(true);
    expect([...half].every((c) => c === 0)).toBe(true);
  });

  it('marks the cells outside an L-shaped outline', () => {
    const cells = drawerCells(drawer([], true), 1);
    expect([...cells]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1]);
  });
});

describe('restingLevels', () => {
  it('copies `inside` on layer 1', () => {
    const layout = drawer([base], true);
    const inside = drawerCells(layout, 1);
    const level = restingLevels(layout, 1, 1, inside);
    expect(level).not.toBe(inside);
    expect([...level]).toEqual([...inside]);
  });

  it('raises the cells over a lower bin to its top on layer 2', () => {
    const level = levelsOn(drawer([base]), 2, 1);
    expect([...level]).toEqual([3, 3, 0, 0, 3, 3, 0, 0, 0, 0, 0, 0]);
  });
});

describe('roomFor', () => {
  const upper = createTestBin({ id: binId('upper'), layerId: layerId('layer2'), x: gridUnits(3) });

  it('fits a bin on the lower bin only while it stays under the drawer', () => {
    const layout = drawer([base]);
    const level = levelsOn(layout, 2, 1);
    expect(roomFor(layout, 2, 3, 1, level)(rect(0, 0, 1, 1))).toBe(true);
    expect(roomFor(layout, 2, 4, 1, level)(rect(0, 0, 1, 1))).toBe(false);
  });

  it('refuses a rect over a bin on the same layer', () => {
    const layout = drawer([base, upper]);
    const room = roomFor(layout, 2, 3, 1, levelsOn(layout, 2, 1));
    expect(room(rect(2, 0, 1, 1))).toBe(true);
    expect(room(rect(3, 0, 1, 1))).toBe(false);
    expect(room(rect(2, 0, 2, 1))).toBe(false);
  });

  it('refuses a rect on a cell outside the drawer', () => {
    const layout = drawer([base], true);
    const room = roomFor(layout, 2, 3, 1, levelsOn(layout, 2, 1));
    expect(room(rect(1, 2, 1, 1))).toBe(true);
    expect(room(rect(2, 2, 1, 1))).toBe(false);
  });

  it('works in half steps around a bin at a half-unit position', () => {
    const half = createTestBin({ id: binId('half'), x: gridUnits(0.5), y: gridUnits(0.5) });
    const layout = drawer([half]);
    const level = levelsOn(layout, 2, 0.5);
    expect(roomFor(layout, 2, 3, 0.5, level)(rect(0.5, 0.5, 1, 1))).toBe(true);
    expect(roomFor(layout, 2, 4, 0.5, level)(rect(0.5, 0.5, 1, 1))).toBe(false);
    expect(roomFor(layout, 2, 4, 0.5, level)(rect(1.5, 0, 1, 1))).toBe(true);
  });
});

describe('flatBelow', () => {
  it('holds only where every cell rests on the lower bin', () => {
    const layout = drawer([base]);
    const flat = flatBelow(layout, 1, levelsOn(layout, 2, 1));
    expect(flat(rect(0, 0, 2, 2))).toBe(true);
    expect(flat(rect(0, 0, 3, 2))).toBe(false);
    expect(flat(rect(2, 0, 1, 1))).toBe(false);
  });

  it('works in half steps around a bin at a half-unit position', () => {
    const half = createTestBin({ id: binId('half'), x: gridUnits(0.5), y: gridUnits(0.5) });
    const layout = drawer([half]);
    const flat = flatBelow(layout, 0.5, levelsOn(layout, 2, 0.5));
    expect(flat(rect(0.5, 0.5, 1, 1))).toBe(true);
    expect(flat(rect(0, 0.5, 1, 1))).toBe(false);
    expect(flat(rect(1, 0.5, 1, 1))).toBe(false);
  });
});
