import { describe, expect, it } from 'vitest';
import { followEdge } from './edgePath';
import { renderPhoto, sampleRing, type Layer, type Rgb } from './testing/syntheticPhoto';
import type { ImageDataLike, Point } from './types';

const W = 640;
const H = 480;
const GLASS: Rgb = [38, 36, 40];
const STEEL: Rgb = [150, 154, 160];

const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const TOOL = box(200, 180, 440, 300);

function photo(surface: Rgb, layers: readonly Layer[]): ImageDataLike {
  return renderPhoto({ width: W, height: H, surface, layers, blur: 1.2, noise: 3 });
}

/** The offsets of the points beside the middle of the tool's upper edge. */
function alongTop(path: NonNullable<ReturnType<typeof followEdge>>): {
  offsets: number[];
  clear: number[];
} {
  const at = path.points
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.x > 240 && p.x < 400 && p.y < 240)
    .map(({ i }) => i);
  return { offsets: at.map((i) => path.offsets[i]), clear: at.map((i) => path.clear[i]) };
}

const mean = (values: readonly number[]): number =>
  values.reduce((sum, v) => sum + v, 0) / values.length;
const spread = (values: readonly number[]): number =>
  Math.sqrt(mean(values.map((v) => (v - mean(values)) ** 2)));

describe('followEdge', () => {
  it.each([
    ['outside', 4, -4],
    ['inside', -3, 3],
  ])('finds the edge of a tool from a ring drawn %s it', (_side, off, expected) => {
    const ring = sampleRing(box(200 - off, 180 - off, 440 + off, 300 + off), 20);
    const path = followEdge(photo(GLASS, [{ outline: TOOL, colour: STEEL }]), ring, { reach: 7 });
    expect(path).not.toBeNull();
    if (path === null) return;
    const top = alongTop(path);
    expect(mean(top.offsets)).toBeCloseTo(expected, 0);
    expect(Math.abs(mean(top.offsets) - expected)).toBeLessThan(0.4);
    expect(spread(top.offsets)).toBeLessThan(0.3);
    expect(Math.min(...top.clear)).toBeGreaterThan(0.5);
  });

  it('finds an edge whose surface is nearly the colour of the tool, beside one that is not', () => {
    // Over the tool's upper edge the surface is a reflection, and no longer the glass.
    const reflection: Layer = { outline: box(120, 60, 520, 240), colour: [128, 127, 126] };
    const ring = sampleRing(box(197, 177, 443, 303), 20);
    const path = followEdge(photo(GLASS, [reflection, { outline: TOOL, colour: STEEL }]), ring, {
      reach: 7,
    });
    expect(path).not.toBeNull();
    if (path === null) return;
    const top = alongTop(path);
    expect(Math.abs(mean(top.offsets) + 3)).toBeLessThan(0.5);
    expect(spread(top.offsets)).toBeLessThan(0.4);
  });

  it('is not moved by a glint beside a stretch of the edge', () => {
    const glint: Layer = { outline: box(300, 170, 330, 176), colour: [240, 238, 230] };
    const ring = sampleRing(box(197, 177, 443, 303), 20);
    const path = followEdge(photo(GLASS, [{ outline: TOOL, colour: STEEL }, glint]), ring, {
      reach: 7,
    });
    expect(path).not.toBeNull();
    if (path === null) return;
    const top = alongTop(path);
    expect(Math.max(...top.offsets.map((offset) => Math.abs(offset + 3)))).toBeLessThan(1);
  });

  it('finds the edge of the tool, not of the shadow it casts', () => {
    const PAPER: Rgb = [238, 238, 232];
    const shadow: Layer = { outline: box(206, 186, 446, 306), colour: [140, 140, 140] };
    const wood: Layer = { outline: TOOL, colour: [150, 110, 70] };
    const ring = sampleRing(box(198, 178, 442, 302), 20);
    const path = followEdge(photo(PAPER, [shadow, wood]), ring, { reach: 8 });
    expect(path).not.toBeNull();
    if (path === null) return;
    // The lower edge, where the shadow lies 6 px wide beside the tool.
    const below = path.points
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.x > 240 && p.x < 400 && p.y > 240)
      .map(({ i }) => path.offsets[i]);
    expect(Math.max(...below.map((offset) => Math.abs(offset + 2)))).toBeLessThan(1);
  });

  it('closes the path: it lies the same wherever the ring starts, also beside a glint at its end', () => {
    // The ring starts at the tool's upper left corner and ends up its left edge.
    const glint: Layer = { outline: box(186, 184, 192, 204), colour: [240, 238, 230] };
    const image = photo(GLASS, [{ outline: TOOL, colour: STEEL }, glint]);
    const ring = sampleRing(box(197, 177, 443, 303), 20);
    const edges = [0, Math.floor(ring.length / 2)].map((start) => {
      const path = followEdge(image, [...ring.slice(start), ...ring.slice(0, start)], { reach: 7 });
      if (path === null) throw new Error('no path');
      return path.points
        .map((p, i) => ({ p, offset: path.offsets[i] }))
        .filter(({ p }) => p.x < 200 && p.y > 184 && p.y < 204)
        .map(({ offset }) => offset);
    });
    expect(edges[0]).toHaveLength(edges[1].length);
    const apart = edges[0].map((offset, i) => Math.abs(offset - edges[1][i]));
    expect(Math.max(...apart)).toBeLessThan(0.5);
  });

  it('stays on the ring, and calls nothing clear, where the photo shows no edge', () => {
    const ring = sampleRing(box(197, 177, 443, 303), 20);
    const path = followEdge(photo(STEEL, [{ outline: TOOL, colour: STEEL }]), ring, { reach: 7 });
    expect(path).not.toBeNull();
    if (path === null) return;
    expect(Math.max(...Array.from(path.offsets, Math.abs))).toBe(0);
    expect(Math.max(...path.clear)).toBe(0);
  });

  it('takes the step from the tool to the surface, of two beside a thin wall', () => {
    // A ring 6 px wide: the path of a hole's outline lies between two edges of the same strength.
    const outer = box(200, 180, 440, 300);
    const inner = box(206, 186, 434, 294);
    const image = photo(GLASS, [
      { outline: outer, colour: STEEL },
      { outline: inner, colour: GLASS },
    ]);
    const between = sampleRing(box(203, 183, 437, 297), 20);
    const asHole = followEdge(image, between, { reach: 6, hole: true });
    const asTool = followEdge(image, between, { reach: 6 });
    expect(asHole).not.toBeNull();
    expect(asTool).not.toBeNull();
    if (asHole === null || asTool === null) return;
    // Either way the normal runs from the tool to the surface, and the edge lies 3 px along it.
    expect(Math.abs(mean(alongTop(asHole).offsets) - 3)).toBeLessThan(0.5);
    expect(Math.abs(mean(alongTop(asTool).offsets) - 3)).toBeLessThan(0.5);
  });

  it('gives nothing for a ring too small to look from', () => {
    const image = photo(GLASS, [{ outline: TOOL, colour: STEEL }]);
    expect(followEdge(image, [{ x: 1, y: 1 }], { reach: 7 })).toBeNull();
    expect(followEdge(image, box(10, 10, 11, 11), { reach: 7 })).toBeNull();
  });
});
