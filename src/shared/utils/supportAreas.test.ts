import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import { ExtrudeGeometry, Matrix4, Shape } from 'three';
import type { PrintedMesh } from './supportAreas';
import { supportAreas } from './supportAreas';

/** A side view, x and z in mm, made `depth` mm deep. Each face has corners of its own. */
function print(depth: number, ...outlines: readonly (readonly [number, number])[][]): PrintedMesh {
  const vertices: number[] = [];
  for (const outline of outlines) {
    const shape = new Shape();
    outline.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, z) : shape.lineTo(x, z)));
    const solid: BufferGeometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    solid.applyMatrix4(new Matrix4().makeRotationX(Math.PI / 2));
    vertices.push(...solid.getAttribute('position').array);
  }
  return {
    vertices: Float32Array.from(vertices),
    indices: Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i),
  };
}

function areaOf(surface: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < surface.length; i += 9) {
    const [ax, ay, , bx, by, , cx, cy] = surface.subarray(i, i + 9);
    sum += Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
  }
  return sum;
}

const block = (x0: number, x1: number, z0: number, z1: number): [number, number][] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
/** A gate: two posts and what goes across, `span` mm apart. */
const gate = (span: number) =>
  print(30, [
    ...([
      [0, 0],
      [5, 0],
      [5, 10],
      [5 + span, 10],
      [5 + span, 0],
      [10 + span, 0],
      [10 + span, 15],
      [0, 15],
    ] as [number, number][]),
  ]);

const turned = ({ vertices, indices }: PrintedMesh, degrees: number): PrintedMesh => {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const moved = vertices.map((mm, i) => {
    const [x, y] = [vertices[i - (i % 3)], vertices[i - (i % 3) + 1]];
    return [x * cos - y * sin, x * sin + y * cos, mm][i % 3];
  });
  return { vertices: moved, indices };
};

/** A post with an arm out to one side, whose underside goes up by `rise`. */
const arm = (reach: number, rise = 0) =>
  print(30, [
    [0, 0],
    [5, 0],
    [5, 10],
    [5 + reach, 10 + rise],
    [5 + reach, 15 + rise],
    [0, 15 + rise],
  ]);

describe('supportAreas', () => {
  it('finds nothing on what stands on the bed', () => {
    expect(supportAreas(print(30, block(0, 40, 0, 20)))).toHaveLength(0);
    expect(supportAreas({ vertices: new Float32Array(), indices: new Uint32Array() })).toHaveLength(
      0
    );
  });

  it('finds an arm that reaches out, but not where the wall still holds it', () => {
    const area = areaOf(supportAreas(arm(20)));
    expect(area).toBeGreaterThan(500);
    expect(area).toBeLessThan(600);
  });

  it('leaves out a narrow ledge', () => {
    expect(supportAreas(arm(1.2))).toHaveLength(0);
  });

  it('leaves out a short bridge, and finds a long one', () => {
    expect(supportAreas(gate(18))).toHaveLength(0);
    expect(areaOf(supportAreas(gate(40)))).toBeGreaterThan(1000);
  });

  it('measures a bridge square to its walls, whichever way it is turned', () => {
    for (let degrees = 0; degrees < 180; degrees += 7.5) {
      expect(supportAreas(turned(gate(19.5), degrees)), `${degrees}°`).toHaveLength(0);
      expect(areaOf(supportAreas(turned(gate(21), degrees))), `${degrees}°`).toBeGreaterThan(300);
    }
  });

  it('takes a bridge to be level: a slope between two walls hangs, a round top does not', () => {
    const slope = print(30, [
      [0, 0],
      [5, 0],
      [5, 10],
      [23, 15],
      [23, 0],
      [28, 0],
      [28, 20],
      [0, 20],
    ]);
    expect(areaOf(supportAreas(slope))).toBeGreaterThan(300);
    const arch = Array.from({ length: 13 }, (_, i): [number, number] => {
      const angle = Math.PI - (i * Math.PI) / 12;
      return [14 + 9 * Math.cos(angle), 5 + 9 * Math.sin(angle)];
    });
    const tunnel = print(30, [[0, 0], [5, 0], ...arch, [23, 0], [28, 0], [28, 20], [0, 20]]);
    expect(supportAreas(tunnel)).toHaveLength(0);
  });

  it('takes no bridge to hold what prints before its ends are there', () => {
    const outline: [number, number][] = [
      [0, 0],
      [5, 0],
      [5, 10],
      [15, 4],
      [25, 10],
      [25, 0],
      [30, 0],
      [30, 15],
      [0, 15],
    ];
    const flipped = outline.map(([x, z]): [number, number] => [x, -z]).reverse();
    const upright = areaOf(supportAreas(print(30, outline)));
    expect(upright / (20 * 30)).toBeGreaterThan(0.7);
    const upsideDown = areaOf(supportAreas(print(30, flipped), { upsideDown: true }));
    expect(upsideDown).toBeCloseTo(upright, 0);
  });

  it('spans a slope from side to side, where both walls hold it at one height', () => {
    const quads = [
      // The underside, from 10 mm up to 16 mm, and the walls down from its two sides.
      [
        [0, 0, 10],
        [0, 18, 10],
        [30, 18, 16],
        [30, 0, 16],
      ],
      [
        [0, 0, 0],
        [0, 0, 10],
        [30, 0, 16],
        [30, 0, 0],
      ],
      [
        [0, 18, 0],
        [30, 18, 0],
        [30, 18, 16],
        [0, 18, 10],
      ],
      // The outside above both ends.
      [
        [0, 0, 10],
        [0, 0, 20],
        [0, 18, 20],
        [0, 18, 10],
      ],
      [
        [30, 0, 16],
        [30, 18, 16],
        [30, 18, 20],
        [30, 0, 20],
      ],
    ];
    const vertices = Float32Array.from(quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flat()));
    const indices = Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
    expect(supportAreas({ vertices, indices })).toHaveLength(0);
  });

  it('takes larger pieces on a very large print, and finds the same', () => {
    const wide = print(1344, [
      [0, 0],
      [10, 0],
      [10, 10],
      [1344, 10],
      [1344, 15],
      [0, 15],
    ]);
    const surface = supportAreas(wide);
    expect(surface.length / 9).toBeLessThan(200_000);
    expect(areaOf(surface) / ((1334 - 1.5) * 1344)).toBeCloseTo(1, 2);
  });

  it('gets through a mesh with a broken corner', () => {
    const { vertices, indices } = arm(20);
    const broken = Float32Array.from([...vertices, 0, 0, NaN, 1, 0, 9, 0, 1, 9]);
    const all = Uint32Array.from({ length: broken.length / 3 }, (_, i) => i);
    expect(areaOf(supportAreas({ vertices: broken, indices: all }))).toBeCloseTo(
      areaOf(supportAreas({ vertices, indices }))
    );
  });

  it('gets through a top with a corner at infinity', () => {
    const arm = print(30, block(0, 10, 0, 30), block(10, 40, 20, 30));
    const [x, y] = [60, 60];
    const vertices = Float32Array.from([...arm.vertices, x, y, 20, Infinity, y, 20, x, 90, 20]);
    const count = arm.indices.length;
    const indices = Uint32Array.from([...arm.indices, count, count + 1, count + 2]);
    expect(areaOf(supportAreas({ vertices, indices }))).toBeCloseTo(areaOf(supportAreas(arm)));
  });

  it('leaves out a slope of 45°, and finds a flatter one', () => {
    expect(supportAreas(arm(20, 20))).toHaveLength(0);
    expect(areaOf(supportAreas(arm(20, 8)))).toBeGreaterThan(400);
  });

  it('finds the other side of a print that goes on the bed upside down', () => {
    const table = print(30, [
      [0, 10],
      [40, 10],
      [40, 15],
      [25, 15],
      [25, 20],
      [15, 20],
      [15, 15],
      [0, 15],
    ]);
    expect(supportAreas(table)).toHaveLength(0);
    expect(areaOf(supportAreas(table, { upsideDown: true }))).toBeGreaterThan(700);
  });

  it('takes a body to be held by feet that it only touches', () => {
    const feet = [block(0, 18, 0, 5), block(22, 40, 0, 5)];
    expect(supportAreas(print(30, ...feet, block(0, 40, 5, 20)))).toHaveLength(0);
    const overhang = areaOf(supportAreas(print(30, ...feet, block(0, 60, 5, 20))));
    expect(overhang).toBeGreaterThan(500);
    expect(overhang).toBeLessThan(600);
  });

  it('finds a slope that starts at the height of a floor below it', () => {
    const floor = block(0, 60, 0, 10);
    const slope = (x0: number): [number, number][] => [
      [x0, 10],
      [x0 + 60, 28],
      [x0 + 60, 32],
      [x0, 14],
    ];
    const alone = areaOf(supportAreas(print(30, block(-10, 0, 0, 14), slope(0))));
    expect(alone).toBeGreaterThan(1000);
    const above = areaOf(supportAreas(print(30, block(-10, 0, 0, 14), floor, slope(0))));
    expect(above).toBeGreaterThan(alone * 0.8);
  });

  it('takes the flat part of a bent underside to be held by feet', () => {
    const bent: [number, number][] = [
      [-30, 14],
      [0, 5],
      [40, 5],
      [40, 20],
      [-30, 20],
    ];
    const area = areaOf(supportAreas(print(30, block(0, 40, 0, 5), bent)));
    expect(area).toBeGreaterThan(700);
    expect(area).toBeLessThan(900);
  });

  it('takes a floor to hold only where the underside touches it', () => {
    const bent: [number, number][] = [
      [-30, 14],
      [0, 5],
      [40, 5],
      [40, 20],
      [-30, 20],
    ];
    const short = areaOf(supportAreas(print(18, block(0, 40, 0, 5), bent)));
    expect(short).toBeGreaterThan(400);
    const long = areaOf(supportAreas(print(18, block(-30, 40, 0, 5), bent)));
    expect(long).toBeGreaterThanOrEqual(short);
  });

  it('takes a wall to hold a bridge that has a hair-thin triangle next to it', () => {
    const bridge = gate(18);
    const at = (x: number, y: number, z: number): number[] => [x, -y, z];
    const hair = [...at(5, 0, 10), ...at(5.002, 30, 10), ...at(5, 30, 10)];
    const vertices = Float32Array.from([...bridge.vertices, ...hair]);
    const indices = Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
    expect(supportAreas({ vertices, indices })).toHaveLength(0);
  });

  it('leaves out small patches that are apart, however many one underside has', () => {
    const pillars = [0, 27, 54, 81].map((x) => block(x, x + 5, 0, 5));
    expect(supportAreas(print(0.4, ...pillars, block(0, 86, 5, 10)))).toHaveLength(0);
  });

  it('leaves out a patch too small to matter', () => {
    const narrow = print(2, [
      [0, 0],
      [5, 0],
      [5, 10],
      [10, 10],
      [10, 15],
      [0, 15],
    ]);
    expect(supportAreas(narrow)).toHaveLength(0);
  });
});
