import { describe, expect, it } from 'vitest';
import { BufferGeometry, ExtrudeGeometry, Matrix4, Shape } from 'three';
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
