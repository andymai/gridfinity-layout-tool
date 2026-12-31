import { describe, expect, it } from 'vitest';
import { polylineCrosses } from '@/shared/utils/outlineSegments';
import { finishModelOutline, outlinesOfModelTrace, smoothModelOutline } from './modelOutline';
import {
  outlineError,
  renderPhoto,
  sampleRing,
  signedDistance,
  type Layer,
  type Rgb,
} from './testing/syntheticPhoto';
import type { ImageDataLike, Point } from './types';

const W = 960;
const H = 720;
const GLASS: Rgb = [38, 36, 40];
const STEEL: Rgb = [150, 154, 160];
const WHITE: Rgb = [238, 238, 232];
const GLARE: Rgb = [235, 230, 225];

function arc(cx: number, cy: number, r: number, from: number, to: number, n = 32): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

// A scoop: a round bowl on a tapered handle, turned a little, in image pixels.
const SCOOP: Point[] = [
  ...arc(-200, 0, 70, Math.PI * 0.3, Math.PI * 1.7),
  { x: -120, y: -30 },
  { x: 230, y: -42 },
  ...arc(230, 0, 42, -Math.PI / 2, Math.PI / 2, 12),
  { x: -120, y: 30 },
].map((p) => ({
  x: W / 2 + p.x * Math.cos(0.12) - p.y * Math.sin(0.12),
  y: H / 2 + p.x * Math.sin(0.12) + p.y * Math.cos(0.12),
}));

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/**
 * The outline as a model draws it by eye: some 48 points, each off the true
 * edge by a drift that changes slowly around the tool, plus a jitter of its own.
 */
function byEye(truth: readonly Point[], drift: number, jitter: number, seed = 7): Point[] {
  const random = seeded(seed);
  const dense = sampleRing(truth, 1);
  const count = 48;
  return Array.from({ length: count }, (_, i) => {
    const at = Math.floor((i * dense.length) / count);
    const p = dense[at];
    const before = dense[(at - 3 + dense.length) % dense.length];
    const after = dense[(at + 3) % dense.length];
    const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    const normal = { x: (after.y - before.y) / length, y: -(after.x - before.x) / length };
    const off = drift * Math.sin((2 * Math.PI * i) / count + 1) + jitter * (2 * random() - 1);
    return { x: p.x + normal.x * off, y: p.y + normal.y * off };
  });
}

function photo(surface: Rgb, tool: Rgb, extra: readonly Layer[] = []): ImageDataLike {
  return renderPhoto({
    width: W,
    height: H,
    surface,
    layers: [{ outline: SCOOP, colour: tool }, ...extra],
    blur: 1.2,
    noise: 3,
  });
}

describe('finishModelOutline', () => {
  it('moves a by-eye outline onto the edge of the tool', () => {
    const sketch = byEye(SCOOP, 3, 1.5);
    const before = outlineError(smoothModelOutline(sketch, W / 1568), SCOOP);
    const after = outlineError(finishModelOutline(photo(GLASS, STEEL), sketch), SCOOP);
    expect(before.p95).toBeGreaterThan(2.5);
    expect(Math.abs(after.bias)).toBeLessThan(0.4);
    expect(after.meanAbs).toBeLessThan(0.6);
    expect(after.p95).toBeLessThan(1.5);
    // The sketch cuts the two sharp corners where the bowl meets the handle, and stays smooth there.
    expect(after.missed).toBeLessThan(before.missed);
  });

  it('does the same on a light surface, and for a sketch that is all too large', () => {
    const large = byEye(SCOOP, 0, 1, 11).map((p, i, ring) => {
      const centre = ring.reduce(
        (sum, q) => ({ x: sum.x + q.x / ring.length, y: sum.y + q.y / ring.length }),
        {
          x: 0,
          y: 0,
        }
      );
      const length = Math.hypot(p.x - centre.x, p.y - centre.y) || 1;
      return { x: p.x + ((p.x - centre.x) / length) * 3, y: p.y + ((p.y - centre.y) / length) * 3 };
    });
    const after = outlineError(finishModelOutline(photo(WHITE, STEEL), large), SCOOP);
    expect(after.meanAbs).toBeLessThan(0.8);
    expect(after.p95).toBeLessThan(2);
  });

  it('does not follow glare that crosses the edge', () => {
    // A bright patch over the handle's upper edge, as a lamp on a glass counter leaves.
    const glare: Layer = {
      outline: arc(W / 2 + 60, H / 2 - 50, 34, 0, 2 * Math.PI),
      colour: GLARE,
      opacity: 0.9,
      soften: 3,
    };
    const sketch = byEye(SCOOP, 2, 1, 3);
    const finished = finishModelOutline(photo(GLASS, STEEL, [glare]), sketch);
    const error = outlineError(finished, SCOOP);
    expect(error.p95).toBeLessThan(2.5);
    expect(error.missed).toBeLessThan(6);
    expect(polylineCrosses(finished)).toBe(false);
  });

  // The handle's upper edge, which is straight: how far the outline strays from the line through it.
  function waver(ring: readonly Point[]): number {
    const turned = (x: number, y: number): Point => ({
      x: W / 2 + x * Math.cos(0.12) - y * Math.sin(0.12),
      y: H / 2 + x * Math.sin(0.12) + y * Math.cos(0.12),
    });
    const a = turned(-120, -30);
    const b = turned(230, -42);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const along = sampleRing(ring, 1)
      .map((p) => ({
        t: ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length ** 2,
        d: ((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length,
      }))
      .filter(({ t, d }) => t > 0.15 && t < 0.85 && Math.abs(d) < 15);
    const mean = along.reduce((sum, { d }) => sum + d, 0) / along.length;
    return Math.sqrt(along.reduce((sum, { d }) => sum + (d - mean) ** 2, 0) / along.length);
  }

  it('draws a straight edge straight, though the sketch wavers along it', () => {
    const sketch = byEye(SCOOP, 3, 3);
    expect(waver(smoothModelOutline(sketch, W / 1568))).toBeGreaterThan(0.8);
    expect(waver(finishModelOutline(photo(GLASS, STEEL), sketch))).toBeLessThan(0.2);
  });

  it('eases back to the sketch where glare hides a stretch of a straight edge, with no notch', () => {
    const turned = (x: number, y: number): Point => ({
      x: W / 2 + x * Math.cos(0.12) - y * Math.sin(0.12),
      y: H / 2 + x * Math.sin(0.12) + y * Math.cos(0.12),
    });
    // The tool's own colour over 150 px of the handle's upper edge: no edge shows there.
    const glare: Layer = {
      outline: [turned(-20, -70), turned(130, -70), turned(130, -20), turned(-20, -20)],
      colour: STEEL,
    };
    const finished = finishModelOutline(photo(GLASS, STEEL, [glare]), byEye(SCOOP, 4, 0));
    const a = turned(-120, -30);
    const b = turned(230, -42);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const along = sampleRing(finished, 1)
      .map((p) => ({
        t: ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length,
        d: ((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length,
      }))
      .filter(({ t, d }) => t > 40 && t < 310 && Math.abs(d) < 15)
      .sort((p, q) => p.t - q.t);
    const steps = along.slice(6).map(({ d }, i) => Math.abs(d - along[i].d));
    // 2.2 px in 6 px where the offset ends at one place.
    expect(Math.max(...steps)).toBeLessThan(1.5);
  });

  it('moves a short stretch of edge that shows between two glares the whole way', () => {
    const turned = (x: number, y: number): Point => ({
      x: W / 2 + x * Math.cos(0.12) - y * Math.sin(0.12),
      y: H / 2 + x * Math.sin(0.12) + y * Math.cos(0.12),
    });
    const cover = (from: number, to: number): Layer => ({
      outline: [turned(from, -70), turned(to, -70), turned(to, -20), turned(from, -20)],
      colour: STEEL,
    });
    // 16 px of the handle's upper edge show, with 80 px hidden either side.
    const image = photo(GLASS, STEEL, [cover(-40, 40), cover(56, 136)]);
    const sketch = sampleRing(SCOOP, 12).map((p) => ({ x: p.x, y: p.y - 4 }));
    const finished = finishModelOutline(image, sketch);
    const a = turned(-120, -30);
    const b = turned(230, -42);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const shown = sampleRing(finished, 1)
      .map((p) => ({
        t: ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length,
        d: ((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / length,
      }))
      .filter(({ t, d }) => t > 164 && t < 172 && Math.abs(d) < 15);
    expect(shown.length).toBeGreaterThan(0);
    expect(Math.max(...shown.map(({ d }) => Math.abs(d)))).toBeLessThan(0.4);
  });

  it('is not pulled to a short mark beside a tool whose edge does not show', () => {
    const turned = (x: number, y: number): Point => ({
      x: W / 2 + x * Math.cos(0.12) - y * Math.sin(0.12),
      y: H / 2 + x * Math.sin(0.12) + y * Math.cos(0.12),
    });
    // 8 px long, 3 px outside the handle's lower edge.
    const mark: Layer = {
      outline: [turned(50, 39), turned(58, 39), turned(58, 41), turned(50, 41)],
      colour: [30, 30, 30],
    };
    const sketch = byEye(SCOOP, 3, 1.5);
    const smooth = smoothModelOutline(sketch, W / 1568);
    const finished = finishModelOutline(photo(STEEL, STEEL, [mark]), sketch);
    const off = sampleRing(finished, 1).map((p) => Math.abs(signedDistance(p, smooth)));
    expect(Math.max(...off)).toBeLessThan(1);
  });

  it('finds the edge where a reflection lies beside the tool, as a lamp leaves on glass', () => {
    // Along the handle's upper edge the surface is no longer the glass: it is nearly the tool's colour.
    const reflection: Layer = {
      outline: [
        { x: W / 2 - 180, y: H / 2 - 190 },
        { x: W / 2 + 330, y: H / 2 - 190 },
        { x: W / 2 + 330, y: H / 2 + 5 },
        { x: W / 2 - 180, y: H / 2 - 10 },
      ],
      colour: [128, 127, 126],
      soften: 8,
    };
    const lit = renderPhoto({
      width: W,
      height: H,
      surface: GLASS,
      layers: [reflection, { outline: SCOOP, colour: STEEL }],
      blur: 1.2,
      noise: 3,
    });
    const finished = finishModelOutline(lit, byEye(SCOOP, 3, 1.5));
    const error = outlineError(finished, SCOOP);
    expect(error.meanAbs).toBeLessThan(0.6);
    expect(error.p95).toBeLessThan(1.5);
    expect(waver(finished)).toBeLessThan(0.3);
  });

  it('leaves the smooth sketch where the photo shows no edge', () => {
    const sketch = byEye(SCOOP, 3, 1.5);
    const smooth = smoothModelOutline(sketch, W / 1568);
    const finished = finishModelOutline(photo(STEEL, STEEL), sketch);
    expect(outlineError(finished, smooth).p95).toBeLessThan(1);
  });

  it('gives a smooth ring with far fewer points than pixels around it', () => {
    const finished = finishModelOutline(photo(GLASS, STEEL), byEye(SCOOP, 3, 1.5));
    expect(finished.length).toBeGreaterThan(20);
    expect(finished.length).toBeLessThan(400);
    // No corner sharper than a right angle on a tool that has none.
    const sharp = finished.filter((p, i) => {
      const a = finished[(i - 1 + finished.length) % finished.length];
      const b = finished[(i + 1) % finished.length];
      const u = { x: p.x - a.x, y: p.y - a.y };
      const v = { x: b.x - p.x, y: b.y - p.y };
      const cos =
        (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) || 1) * (Math.hypot(v.x, v.y) || 1));
      return cos < 0;
    });
    expect(sharp).toEqual([]);
  });

  it('gives a sketch of two points back', () => {
    const two = [
      { x: 1, y: 1 },
      { x: 9, y: 9 },
    ];
    expect(finishModelOutline(photo(GLASS, STEEL), two)).toEqual(two);
  });

  const box = (x0: number, y0: number, x1: number, y1: number): Point[] => [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const alone = (outline: readonly Point[], extra: readonly Layer[] = []): ImageDataLike =>
    renderPhoto({
      width: W,
      height: H,
      surface: GLASS,
      layers: [{ outline, colour: STEEL }, ...extra],
      blur: 1.2,
      noise: 3,
    });

  it.each([
    [14, 2],
    [22, -3],
  ])('moves the outline of a tool %i px wide that was drawn %i px off', (width, off) => {
    const bar = box(200, 300, 700, 300 + width);
    const sketch = sampleRing(box(200 - off, 300 - off, 700 + off, 300 + width + off), 24);
    const error = outlineError(finishModelOutline(alone(bar), sketch), bar);
    expect(error.meanAbs).toBeLessThan(0.6);
  });

  it('keeps the move of the whole outline when it folds in the corners', () => {
    const tool = box(300, 250, 420, 370);
    const sketch = sampleRing(box(295, 245, 425, 375), 20);
    const error = outlineError(finishModelOutline(alone(tool), sketch), tool);
    expect(error.meanAbs).toBeLessThan(0.8);
  });

  it('leaves a sketch far longer than the photo is round as it is, smoothed', () => {
    const zigzag = Array.from({ length: 101 }, (_, i) => ({
      x: i % 2 === 0 ? 10 : W - 10,
      y: 10 + (i * (H - 20)) / 100,
    }));
    expect(finishModelOutline(photo(GLASS, STEEL), zigzag)).toEqual(
      smoothModelOutline(zigzag, W / 1568)
    );
  });

  it('moves the outline of a hole onto its edge, when the wall beside it is thin', () => {
    // The wall is 5 px, so a search outward from the hole meets the edge of the tool first.
    const tool = arc(360, 310, 60, 0, 2 * Math.PI, 64).slice(0, -1);
    const hole = arc(360, 310, 55, 0, 2 * Math.PI, 64).slice(0, -1);
    const image = alone(tool, [{ outline: hole, colour: GLASS }]);
    const sketch = arc(360, 310, 57, 0, 2 * Math.PI, 40).slice(0, -1);
    const asHole = outlineError(finishModelOutline(image, sketch, { hole: true }), hole);
    const asTool = outlineError(finishModelOutline(image, sketch), hole);
    expect(asHole.meanAbs).toBeLessThan(0.6);
    expect(asTool.meanAbs).toBeGreaterThan(asHole.meanAbs * 3);
  });
});

describe('outlinesOfModelTrace', () => {
  const grid = (ring: readonly Point[]): [number, number][] =>
    ring.map((p) => [(p.x / W) * 1000, (p.y / H) * 1000]);
  const trace = {
    tools: [{ name: 'Ice cream scoop', outline: grid(byEye(SCOOP, 3, 1.5)), holes: [] }],
  };

  it('turns the grid into the pixels of the photo, and finishes each tool on it', () => {
    const [tool] = outlinesOfModelTrace(trace, { width: W, height: H }, photo(GLASS, STEEL));
    expect(tool.name).toBe('Ice cream scoop');
    expect(tool.holes).toEqual([]);
    expect(outlineError(tool.contour, SCOOP).p95).toBeLessThan(1.5);
  });

  it('drops a tool whose outline crosses itself', () => {
    const bow: [number, number][] = [
      [200, 200],
      [600, 600],
      [600, 200],
      [200, 600],
    ];
    const tools = [...trace.tools, { name: 'Bow', outline: bow, holes: [] }];
    const outlines = outlinesOfModelTrace({ tools }, { width: W, height: H });
    expect(outlines.map((tool) => tool.name)).toEqual(['Ice cream scoop']);
  });

  it('keeps a thin part as the model drew it when smoothing folds it', () => {
    // A zigzag wire under 1 px thick: the average at each bend passes its two sides through each other.
    const wire: [number, number][] = [
      [200, 399.6],
      [300, 505.4],
      [400, 399.6],
      [500, 505.4],
      [600, 399.6],
      [700, 505.4],
      [700, 506.2],
      [600, 400.4],
      [500, 506.2],
      [400, 400.4],
      [300, 506.2],
      [200, 400.4],
    ];
    const size = { width: W, height: H };
    const drawn = wire.map(([x, y]) => ({ x: (x / 1000) * W, y: (y / 1000) * H }));
    expect(polylineCrosses(smoothModelOutline(drawn, W / 1568))).toBe(true);

    const outlines = outlinesOfModelTrace(
      { tools: [{ name: 'Wire', outline: wire, holes: [] }] },
      size
    );
    expect(outlines).toHaveLength(1);
    expect(outlines[0].contour).toEqual(drawn);
  });

  it('only smooths the outlines for a caller with no photo', () => {
    const [tool] = outlinesOfModelTrace(trace, { width: W, height: H });
    const error = outlineError(tool.contour, SCOOP);
    expect(error.p95).toBeGreaterThan(2.5);
    expect(error.missed).toBeLessThan(8);
    expect(polylineCrosses(tool.contour)).toBe(false);
  });

  it('follows a photo of another size than the one the model saw', () => {
    const [tool] = outlinesOfModelTrace(trace, { width: W * 2, height: H * 2 });
    const xs = tool.contour.map((p) => p.x);
    const truth = SCOOP.map((p) => p.x * 2);
    expect(Math.abs(Math.min(...xs) - Math.min(...truth))).toBeLessThan(12);
    expect(Math.abs(Math.max(...xs) - Math.max(...truth))).toBeLessThan(12);
  });
});
