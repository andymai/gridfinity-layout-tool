import { describe, expect, it } from 'vitest';
import { ALL_QUARTERS, QUARTER, squareOff } from './reliefQuarters';
import type { ReliefLattice } from './reliefSections';

const { ne, nw, sw, se } = QUARTER;
const lattice: ReliefLattice = { left: 0, front: 0, rx: 2, ry: 2, columns: 6, rows: 6 };
const at = (p: number, q: number): number => q * (lattice.columns + 1) + p;

/** Each square of the lattice, less the ones in `missing`. */
function squares(...missing: readonly (readonly [number, number])[]): Uint8Array {
  const kept = new Uint8Array((lattice.columns + 1) * (lattice.rows + 1));
  for (let q = 1; q < lattice.rows; q++) {
    for (let p = 2 - (q % 2); p < lattice.columns; p += 2) kept[at(p, q)] = 1;
  }
  for (const [p, q] of missing) kept[at(p, q)] = 0;
  return kept;
}

describe('squareOff', () => {
  it('ends a full lattice in four straight edges with four corners', () => {
    const cells = squareOff(squares(), lattice, []);
    expect([cells[at(2, 0)], cells[at(6, 2)], cells[at(2, 6)], cells[at(0, 2)]]).toEqual([
      ne | nw,
      nw | sw,
      sw | se,
      ne | se,
    ]);
    expect([cells[at(0, 0)], cells[at(6, 0)], cells[at(6, 6)], cells[at(0, 6)]]).toEqual([
      ne,
      nw,
      sw,
      se,
    ]);
    expect(cells[at(3, 3)]).toBe(ALL_QUARTERS);
  });

  it('leaves a hole for one missing square with all its neighbours', () => {
    expect(squareOff(squares([3, 3]), lattice, [])[at(3, 3)]).toBe(0);
  });

  it('puts no part nearer to an edge than its gap', () => {
    const under = (y: number, gapMm: number): number =>
      squareOff(squares(), lattice, [{ edges: [-20, y, 20, y], gapMm }])[at(2, 0)];
    expect(under(-1.5, 1.5)).toBe(ne | nw);
    expect(under(-1.4, 1.5)).toBe(0);
  });

  it('keeps the parts inside one piece of a split bin', () => {
    const cells = squareOff(squares(), lattice, [], { x0: 0, x1: 12, y0: 1, y1: 12 });
    expect([cells[at(2, 0)], cells[at(2, 6)]]).toEqual([0, sw | se]);
  });
});
