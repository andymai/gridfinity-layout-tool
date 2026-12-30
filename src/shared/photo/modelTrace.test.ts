import { describe, expect, it } from 'vitest';
import {
  TRACE_GRID,
  TRACE_MAX_HOLES,
  TRACE_MAX_POINTS,
  TRACE_MAX_TOOLS,
  TRACE_NAME_MAX,
  readModelTrace,
} from './modelTrace';

const square = (x: number, y: number, side: number): number[][] => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side],
];

const tool = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'Ice cream scoop',
  outline: square(100, 100, 200),
  holes: [],
  ...over,
});

describe('readModelTrace', () => {
  it('reads tools with their outline, holes and name', () => {
    const trace = readModelTrace({
      tools: [tool({ holes: [square(150, 150, 50)] })],
      scale: null,
    });
    expect(trace).toEqual({
      tools: [
        { name: 'Ice cream scoop', outline: square(100, 100, 200), holes: [square(150, 150, 50)] },
      ],
      scale: null,
    });
  });

  it('refuses what is not a trace', () => {
    for (const raw of [null, 'tools', 7, [], {}, { tools: 'none' }, { tools: {} }]) {
      expect(readModelTrace(raw)).toBeNull();
    }
  });

  it('keeps the good tools beside a bad one', () => {
    const trace = readModelTrace({
      tools: [
        tool({ name: 'Good' }),
        null,
        tool({ outline: 'round' }),
        tool({ outline: [[1, 2]] }),
        tool({
          outline: [
            [0, 0],
            [10, 'ten'],
            [10, 10],
          ],
        }),
        tool({
          outline: [
            [0, 0],
            [Number.NaN, 5],
            [10, 10],
            [0, 10],
          ],
        }),
        tool({
          outline: [
            [0, 0],
            [Number.POSITIVE_INFINITY, 5],
            [10, 10],
            [0, 10],
          ],
        }),
        tool({
          outline: [
            [0, 0, 0],
            [10, 0, 0],
            [10, 10, 0],
          ],
        }),
      ],
    });
    expect(trace?.tools.map((found) => found.name)).toEqual(['Good']);
  });

  it('holds each point inside the photo', () => {
    const trace = readModelTrace({
      tools: [
        tool({
          outline: [
            [-50, -1],
            [1e9, 20],
            [600, 5000],
            [20, 600],
          ],
        }),
      ],
    });
    expect(trace?.tools[0]?.outline).toEqual([
      [0, 0],
      [TRACE_GRID, 20],
      [600, TRACE_GRID],
      [20, 600],
    ]);
  });

  it('drops an outline with no area, also one that only repeats a point', () => {
    const line = [
      [10, 10],
      [500, 10],
      [900, 10],
    ];
    const dot = [
      [10, 10],
      [10, 10],
      [10, 10],
      [10, 10],
    ];
    expect(readModelTrace({ tools: [tool({ outline: line }), tool({ outline: dot })] })).toEqual({
      tools: [],
      scale: null,
    });
  });

  it('takes away a point that repeats the one before it, and the closing point', () => {
    const closed = [
      [100, 100],
      [100, 100],
      [300, 100],
      [300, 300],
      [100, 300],
      [100, 100],
    ];
    expect(readModelTrace({ tools: [tool({ outline: closed })] })?.tools[0]?.outline).toEqual(
      square(100, 100, 200)
    );
  });

  it('keeps at most the first tools, and thins a long outline', () => {
    const many = Array.from({ length: TRACE_MAX_TOOLS + 5 }, (_, index) =>
      tool({ name: `Tool ${index}` })
    );
    const circle = Array.from({ length: TRACE_MAX_POINTS * 3 }, (_, index) => {
      const angle = (index / (TRACE_MAX_POINTS * 3)) * 2 * Math.PI;
      return [500 + 300 * Math.cos(angle), 500 + 300 * Math.sin(angle)];
    });
    const trace = readModelTrace({ tools: [tool({ outline: circle }), ...many] });
    expect(trace?.tools).toHaveLength(TRACE_MAX_TOOLS);
    expect(trace?.tools[1]?.name).toBe('Tool 0');
    const thinned = trace?.tools[0]?.outline ?? [];
    expect(thinned.length).toBeLessThanOrEqual(TRACE_MAX_POINTS);
    expect(thinned.length).toBeGreaterThan(TRACE_MAX_POINTS / 2);
    const radii = thinned.map(([x, y]) => Math.hypot(x - 500, y - 500));
    expect(Math.min(...radii)).toBeGreaterThan(299);
  });

  it('keeps at most the first holes, and drops a bad one', () => {
    const holes = [
      'hole',
      [[1, 1]],
      ...Array.from({ length: TRACE_MAX_HOLES + 2 }, (_, index) =>
        square(110 + index * 20, 110, 10)
      ),
    ];
    const found = readModelTrace({ tools: [tool({ holes })] })?.tools[0];
    expect(found?.holes).toHaveLength(TRACE_MAX_HOLES - 2);
    expect(readModelTrace({ tools: [tool({ holes: 'none' })] })?.tools[0]?.holes).toEqual([]);
    expect(readModelTrace({ tools: [{ outline: square(1, 1, 50) }] })?.tools[0]?.holes).toEqual([]);
  });

  it('makes the name one short plain line', () => {
    const named = (name: unknown): string | undefined =>
      readModelTrace({ tools: [tool({ name })] })?.tools[0]?.name;
    expect(named('  Needle-nose\n pliers\u0007\u202E ')).toBe('Needle-nose pliers');
    expect(named(`${'a'.repeat(TRACE_NAME_MAX - 1)}😀b`)).toBe('a'.repeat(TRACE_NAME_MAX - 1));
    expect(named(12)).toBe('');
    expect(named(undefined)).toBe('');
  });

  it('reads a scale of two marks and the length between them', () => {
    const scale = { a: [100, 200], b: [700, 210], lengthMm: 203.2 };
    expect(readModelTrace({ tools: [], scale })?.scale).toEqual(scale);
  });

  it('drops a scale that cannot size a photo', () => {
    const scaled = (scale: unknown): unknown => readModelTrace({ tools: [], scale })?.scale;
    expect(scaled({ a: [100, 200], b: [100, 201], lengthMm: 50 })).toBeNull();
    expect(scaled({ a: [100, 200], b: [700, 200], lengthMm: 0 })).toBeNull();
    expect(scaled({ a: [100, 200], b: [700, 200], lengthMm: -20 })).toBeNull();
    expect(scaled({ a: [100, 200], b: [700, 200], lengthMm: 1e7 })).toBeNull();
    expect(scaled({ a: [100, 200], b: [700, 200], lengthMm: Number.NaN })).toBeNull();
    expect(scaled({ a: [100, 200], b: [700, 200], lengthMm: '200' })).toBeNull();
    expect(scaled({ a: [100], b: [700, 200], lengthMm: 200 })).toBeNull();
    expect(scaled('tape')).toBeNull();
    expect(scaled(undefined)).toBeNull();
  });
});
