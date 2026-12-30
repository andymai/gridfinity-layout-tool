import { describe, expect, it } from 'vitest';
import type { CompartmentConfig, DividerOverride } from '@/shared/types/bin';
import { pointInPolygon } from '@/shared/utils/polygon';
import {
  dividerFootprints,
  dividerJogs,
  dividerRuns,
  runFootprint,
} from '@/shared/utils/dividerRuns';

/** A 2×2 grid, 80 mm across and deep, so each cell is 40 mm and the grid lines meet at 0, 0. */
const grid = (cells: number[], dividerOverrides: DividerOverride[]): CompartmentConfig => ({
  cols: 2,
  rows: 2,
  thickness: 1.2,
  cells,
  dividerOverrides,
});

const moved = (a: number, b: number, offset: number, rakeDeg?: number): DividerOverride => ({
  compartmentA: a,
  compartmentB: b,
  offsetStart: offset,
  offsetEnd: offset,
  ...(rakeDeg === undefined ? {} : { rakeDeg }),
});

const jogs = (config: CompartmentConfig) => dividerJogs(config, 80, 80);

describe('dividerRuns', () => {
  const COLUMN_BESIDE = [0, 1, 0, 2];
  const ROW_IN_FRONT = [0, 0, 1, 2];
  const beside = (cells: number[], through: number, ending: number): CompartmentConfig =>
    grid(cells, [moved(0, 1, through), moved(0, 2, through), moved(1, 2, ending)]);
  const between1And2 = (config: CompartmentConfig, axis: 'x' | 'y') =>
    dividerRuns(config, 80, 80).filter((run) => run.axis === axis);

  it.each([
    ['along X', COLUMN_BESIDE, 'x', -4, 3],
    ['along X', COLUMN_BESIDE, 'x', 4, 3],
    ['along X', COLUMN_BESIDE, 'x', -4, -3],
    ['along X', COLUMN_BESIDE, 'x', 4, -3],
    ['along X', COLUMN_BESIDE, 'x', 4, 0],
    ['along X', COLUMN_BESIDE, 'x', 0, 3],
    ['along Y', ROW_IN_FRONT, 'y', -4, 3],
    ['along Y', ROW_IN_FRONT, 'y', 4, 3],
    ['along Y', ROW_IN_FRONT, 'y', 4, 0],
  ] as const)(
    'ends a divider %s at the one that goes through: %j, %s, %d, %d',
    (_title, cells, axis, through, ending) => {
      const config = beside([...cells], through, ending);
      expect(between1And2(config, axis)).toEqual([
        expect.objectContaining({
          from: through,
          to: 40,
          start: 1,
          end: 2,
          line: 0,
          offsetStart: ending,
          offsetEnd: ending,
        }),
      ]);
      expect(jogs(config)).toEqual([]);
    }
  );

  it('ends a divider on the far side of the one that it meets there', () => {
    const config = grid([1, 0, 2, 0], [moved(0, 1, 4), moved(0, 2, 4), moved(1, 2, 3)]);
    expect(between1And2(config, 'x')).toEqual([expect.objectContaining({ from: -40, to: 4 })]);
    expect(jogs(config)).toEqual([]);
  });

  it.each<[string, DividerOverride[]]>([
    ['pieces with different shifts', [moved(0, 1, -4), moved(0, 2, 4), moved(1, 2, 3)]],
    ['a leaning divider', [moved(0, 1, -4, 10), moved(0, 2, -4, 10), moved(1, 2, 3)]],
    ['a tilted end', [moved(0, 1, 4), moved(0, 2, 4), { ...moved(1, 2, 3), offsetEnd: 5 }]],
    ['a shift past the next grid line', [moved(0, 1, 40), moved(0, 2, 40), moved(1, 2, 3)]],
  ])('keeps the ends on the grid lines for %s', (_title, overrides) => {
    expect(between1And2(grid(COLUMN_BESIDE, overrides), 'x')).toEqual([
      expect.objectContaining({ from: 0, to: 40 }),
    ]);
  });

  it('keeps the ends on the grid lines where the shifts would turn a divider round', () => {
    const cells = [0, 1, 3, 0, 2, 3];
    const inwards = [moved(0, 1, 15), moved(0, 2, 15), moved(1, 3, -15), moved(2, 3, -15)];
    const config = { cols: 3, rows: 2, thickness: 1.2, cells, dividerOverrides: inwards };
    const [run] = dividerRuns(config, 60, 40).filter(({ axis }) => axis === 'x');
    expect([run.from, run.to]).toEqual([-10, 10]);
  });
});

describe('dividerJogs', () => {
  it('joins a wall moved under a merged row to the wall it used to meet', () => {
    // Front row: 0 | 1. Back row: one compartment, 2.
    expect(jogs(grid([0, 1, 2, 2], [moved(0, 2, 5)]))).toEqual([{ x0: 0, y0: 0, x1: 0, y1: 5 }]);
  });

  it('adds nothing where a cross wall already closes the gap', () => {
    expect(jogs(grid([0, 1, 2, 3], [moved(0, 2, 5)]))).toEqual([]);
  });

  it('joins a wall moved the other way, into the row in front', () => {
    // Front row: one compartment, 0. Back row: 1 | 2.
    expect(jogs(grid([0, 0, 1, 2], [moved(0, 1, -5)]))).toEqual([{ x0: 0, y0: -5, x1: 0, y1: 0 }]);
  });

  it('joins a moved wall between columns the same way', () => {
    // Left column: 0 in front, 1 behind. Right column: one compartment, 2.
    expect(jogs(grid([0, 2, 1, 2], [moved(0, 2, 4)]))).toEqual([{ x0: 0, y0: 0, x1: 4, y1: 0 }]);
  });

  it('joins the two moved ends where both pieces moved, by different amounts', () => {
    const params = grid([0, 1, 2, 2], [moved(0, 2, 6), moved(1, 2, 2)]);
    // Both front compartments now reach past the cross wall between them, which ends on the grid line.
    expect(jogs(params)).toEqual([{ x0: 0, y0: 0, x1: 0, y1: 6 }]);
  });

  it('carries the cross wall up to a line whose pieces moved together', () => {
    const params = grid([0, 1, 2, 2], [moved(0, 2, 5), moved(1, 2, 5)]);
    const [crossWall] = dividerRuns(params, 80, 80);
    expect(crossWall).toMatchObject({ axis: 'y', from: -40, to: 5, offsetStart: 0 });
    expect(jogs(params)).toEqual([]);
  });

  it('meets a tilted piece at the end that touches the junction', () => {
    const tilted = { compartmentA: 0, compartmentB: 2, offsetStart: 0, offsetEnd: 3 };
    expect(jogs(grid([0, 1, 2, 2], [tilted]))).toEqual([{ x0: 0, y0: 0, x1: 0, y1: 3 }]);
  });

  it('leaves a leaning piece, a wall on its grid line and a grid without moves alone', () => {
    expect(jogs(grid([0, 1, 2, 2], [moved(0, 2, 5, 10)]))).toEqual([]);
    expect(jogs(grid([0, 1, 2, 2], [moved(0, 2, 0)]))).toEqual([]);
    expect(jogs(grid([0, 1, 2, 2], []))).toEqual([]);
  });

  it('joins a wall to the one that crosses it where both moved', () => {
    // The 2|3 wall stands 3 mm to the right, so 0 and 2 meet above the end of the 0|2 wall.
    expect(jogs(grid([0, 1, 2, 3], [moved(0, 2, 5), moved(2, 3, 3)]))).toEqual([
      { x0: 0, y0: 0, x1: 0, y1: 5 },
    ]);
    // To the left, it is 1 and 3 that meet there.
    expect(jogs(grid([0, 1, 2, 3], [moved(1, 3, 5), moved(2, 3, -3)]))).toEqual([
      { x0: 0, y0: 0, x1: 0, y1: 5 },
    ]);
  });

  it('leaves alone what a crossing wall keeps inside one compartment', () => {
    // 0 fills the left column. The 1|2 wall starts inside it, and opens nothing.
    const stub = grid([0, 1, 0, 2], [moved(0, 1, 4), moved(0, 2, 4), moved(1, 2, 5)]);
    expect(jogs(stub)).toEqual([]);
  });

  it('closes a junction only as far as an angled wall has passed it', () => {
    // 0 fills the left column. The 0|2 wall starts left of the 1|2 wall, and passes its end at 4 mm.
    const passing = { compartmentA: 0, compartmentB: 2, offsetStart: -2, offsetEnd: 18 };
    expect(jogs(grid([0, 1, 0, 2], [moved(0, 1, -2), passing, moved(1, 2, 10)]))).toEqual([
      { x0: 0, y0: 0, x1: 0, y1: 4 },
      { x0: -2, y0: 0, x1: 0, y1: 0 },
    ]);
  });

  it('leaves a move past the next grid line alone', () => {
    expect(jogs(grid([0, 1, 2, 2], [moved(0, 2, 40)]))).toEqual([]);
  });
});

describe('dividerFootprints', () => {
  /** A repeatable series of numbers from 0 to 1. */
  function series(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
  }

  /** The pockets between the walls and the one that each point belongs to, on a raster finer than a wall. */
  function pockets(
    config: CompartmentConfig,
    size: number
  ): { readonly count: number; readonly at: (x: number, y: number) => number } {
    const walls = dividerFootprints(config, size, size, 20).map((wall) =>
      wall.map(([x, y]) => ({ x, y }))
    );
    const step = 0.5;
    const n = size / step;
    const mm = (i: number): number => (i + 0.5) * step - size / 2;
    const pocket = Array.from({ length: n * n }, (_, i): number => {
      const point = { x: mm(i % n), y: mm(Math.floor(i / n)) };
      return walls.some((wall) => pointInPolygon(point, wall)) ? -1 : 0;
    });
    let found = 0;
    for (let i = 0; i < pocket.length; i++) {
      if (pocket[i] !== 0) continue;
      found++;
      const open = [i];
      pocket[i] = found;
      for (let next = open.pop(); next !== undefined; next = open.pop()) {
        const column = next % n;
        for (const [near, inside] of [
          [next - 1, column > 0],
          [next + 1, column < n - 1],
          [next - n, true],
          [next + n, true],
        ] as const) {
          if (inside && pocket[near] === 0) {
            pocket[near] = found;
            open.push(near);
          }
        }
      }
    }
    const index = (at: number): number => Math.floor((at + size / 2) / step);
    return { count: found, at: (x, y) => pocket[index(y) * n + index(x)] };
  }

  it.each<[string, number, number[]]>([
    ['four compartments', 2, [0, 1, 2, 3]],
    ['a merged row', 2, [0, 1, 2, 2]],
    ['a merged column', 2, [0, 1, 0, 2]],
    ['nine compartments', 3, [0, 1, 2, 3, 4, 5, 6, 7, 8]],
    ['merged ones round the middle', 3, [0, 0, 1, 2, 3, 1, 2, 4, 4]],
    ['a corner', 3, [0, 0, 0, 0, 1, 2, 0, 3, 4]],
  ])('keeps the compartments apart however the dividers move: %s', (_title, size, cells) => {
    const random = series(size * 7 + cells.length);
    const pairs = cells.flatMap((id, i) =>
      [i % size < size - 1 ? cells[i + 1] : id, cells[i + size] ?? id].map((b) => [id, b])
    );
    for (let round = 0; round < 60; round++) {
      const offset = (): number => (random() < 0.3 ? 0 : Math.round((random() - 0.5) * 16));
      const seen = new Set<string>();
      const dividerOverrides = pairs.flatMap(([p, q]): DividerOverride[] => {
        const [compartmentA, compartmentB] = p < q ? [p, q] : [q, p];
        const key = `${compartmentA}|${compartmentB}`;
        if (p === q || seen.has(key)) return [];
        seen.add(key);
        const offsetStart = offset();
        const offsetEnd = random() < 0.4 ? offsetStart : offset();
        return [{ compartmentA, compartmentB, offsetStart, offsetEnd }];
      });
      const config = { cols: size, rows: size, thickness: 1.2, cells, dividerOverrides };
      const found = pockets(config, size * 20);
      const middle = (cell: number): number => (cell + 0.5) * 20 - size * 10;
      const owners = new Map<number, number>();
      cells.forEach((id, i) => {
        const pocket = found.at(middle(i % size), middle(Math.floor(i / size)));
        if (pocket === -1) return;
        expect(owners.get(pocket) ?? id, JSON.stringify(dividerOverrides)).toBe(id);
        owners.set(pocket, id);
      });
    }
  });

  it('leaves one pocket per compartment wherever the four walls of a junction stand', () => {
    const pairs = [
      [0, 1],
      [2, 3],
      [0, 2],
      [1, 3],
    ] as const;
    for (let choice = 0; choice < 3 ** pairs.length; choice++) {
      const offsets = pairs.map((_, i) => ((Math.floor(choice / 3 ** i) % 3) - 1) * 5);
      const moves = pairs.map(([a, b], i) => moved(a, b, offsets[i]));
      expect(pockets(grid([0, 1, 2, 3], moves), 40).count, offsets.join()).toBe(4);
    }
  });

  it.each([[[0, 1, 0, 2]], [[1, 0, 2, 0]], [[0, 0, 1, 2]], [[1, 2, 0, 0]]])(
    'leaves one pocket per compartment wherever the three walls of a joint stand: %j',
    (cells) => {
      for (const through of [-5, 0, 5]) {
        for (const ending of [-5, 0, 5]) {
          const moves = [moved(0, 1, through), moved(0, 2, through), moved(1, 2, ending)];
          expect(pockets(grid(cells, moves), 40).count, `${through}, ${ending}`).toBe(3);
        }
      }
    }
  );

  it.each([[[-8, -10, 9, 1, 8, -1, 3, 10]], [[-1, -5, 10, 2, 12, -1, 2, -11]]])(
    'keeps the wall past the point where an angled one leaves the junction: %j',
    (ends) => {
      const tilted = (a: number, b: number, i: number): DividerOverride => ({
        ...moved(a, b, ends[i]),
        offsetEnd: ends[i + 1],
      });
      const moves = [tilted(0, 1, 0), tilted(2, 3, 2), tilted(0, 2, 4), tilted(1, 3, 6)];
      const found = pockets(grid([0, 1, 2, 3], moves), 80);
      const middles = [-20, 20].flatMap((y) => [-20, 20].map((x) => found.at(x, y)));
      expect(new Set(middles).size).toBe(4);
    }
  );

  it('follows a leaning divider to its foot, where its strip is wider', () => {
    const config = { cols: 2, rows: 1, thickness: 2, cells: [0, 1] };
    const lean = { compartmentA: 0, compartmentB: 1, offsetStart: 1, offsetEnd: 1, rakeDeg: 45 };
    const [run] = dividerRuns({ ...config, dividerOverrides: [lean] }, 80, 40);
    const foot = runFootprint(run, config.thickness, 10);
    const xs = foot.map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(11 - Math.SQRT2);
    expect(Math.max(...xs)).toBeCloseTo(11 + Math.SQRT2);
    expect(foot.map(([, y]) => Math.abs(y))).toEqual([20, 20, 20, 20]);
  });
});
