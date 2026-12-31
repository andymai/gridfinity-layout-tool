import { sizedShape } from './traceScene';
import { describe, it, expect } from 'vitest';
import { isOk } from '@/core/result';
import {
  referenceBesideOutlines,
  traceSceneFromOutlines,
  type FinishedOutline,
} from './traceOutlines';
import { detectReference, type SceneReference } from './traceScene';
import type { ImageDataLike, Point } from './types';

const SIZE = { width: 1280, height: 960 };

const rect = (x0: number, y0: number, x1: number, y1: number): Point[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Half a millimetre a pixel. */
const ruler: SceneReference = {
  kind: 'ruler',
  ruler: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, lengthMm: 50 },
};

const RAW = { smooth: false } as const;

describe('traceSceneFromOutlines', () => {
  it('sizes outlines by the reference, largest first', () => {
    const traced = traceSceneFromOutlines(
      [{ contour: rect(600, 100, 700, 150) }, { contour: rect(100, 100, 500, 300) }],
      SIZE,
      ruler,
      RAW
    );

    expect(isOk(traced)).toBe(true);
    if (!isOk(traced)) return;
    expect(traced.value.units).toBe('mm');
    const [big, small] = traced.value.shapes;
    const xs = big.outputPoints.map((p) => p.x);
    const ys = big.outputPoints.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(200, 5);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(100, 5);
    expect(small.imagePoints.map((p) => p.x)).toContain(700);
  });

  it('keeps the name of each outline on its shape, through the sort by size', () => {
    const traced = traceSceneFromOutlines(
      [
        { contour: rect(600, 100, 700, 150), name: 'Bit' },
        { contour: rect(100, 100, 500, 300), name: 'Scoop' },
        { contour: rect(100, 400, 300, 450) },
      ],
      SIZE,
      ruler,
      RAW
    );
    expect(isOk(traced)).toBe(true);
    if (!isOk(traced)) return;
    expect(traced.value.shapes.map((shape) => shape.name)).toEqual(['Scoop', undefined, 'Bit']);
    expect(traced.value.shapes[1]).not.toHaveProperty('name');
    expect(sizedShape(traced.value.shapes[0], null).name).toBe('Scoop');
  });

  it('keeps a notch the colour trace would straighten, since the outline is already on its edge', () => {
    // A 3 px notch mid-edge: under the 4.8 px default tolerance at this size, over the snapped one.
    const notched: Point[] = [
      { x: 100, y: 100 },
      { x: 500, y: 100 },
      { x: 500, y: 300 },
      { x: 300, y: 297 },
      { x: 100, y: 300 },
    ];
    const traced = traceSceneFromOutlines([{ contour: notched }], SIZE, null, RAW);

    expect(isOk(traced) && traced.value.shapes[0].imagePoints).toContainEqual({ x: 300, y: 297 });
  });

  it('drops an outline on the card, and a speck under the smallest tool size', () => {
    const corners = rect(900, 600, 1071, 708) as [Point, Point, Point, Point];
    const card: SceneReference = { kind: 'card', card: { corners, fitness: 1 } };
    const traced = traceSceneFromOutlines(
      [
        { contour: rect(910, 610, 1060, 700) },
        { contour: rect(100, 100, 400, 300) },
        { contour: rect(500, 500, 505, 505) },
      ],
      SIZE,
      card,
      RAW
    );

    expect(isOk(traced) && traced.value.shapes).toHaveLength(1);
  });

  it('marks a tool lying in the hole of another', () => {
    const ring: FinishedOutline = {
      contour: rect(100, 100, 700, 700),
      holes: [rect(200, 200, 600, 600)],
    };
    const key: FinishedOutline = { contour: rect(300, 300, 450, 450) };
    const traced = traceSceneFromOutlines([key, ring], SIZE, null, RAW);

    expect(isOk(traced)).toBe(true);
    if (!isOk(traced)) return;
    const [outer, inner] = traced.value.shapes;
    expect(outer.holes).toHaveLength(1);
    expect(outer.inHole).toBeUndefined();
    expect(inner.inHole).toBe(true);
  });

  it('keeps a straight edge straight when the outline comes simplified to its corners', () => {
    // The service simplifies, so a long edge arrives as its two ends.
    const traced = traceSceneFromOutlines([{ contour: rect(200, 150, 600, 300) }], SIZE, ruler);

    expect(isOk(traced)).toBe(true);
    if (!isOk(traced)) return;
    const xs = traced.value.shapes[0].imagePoints.map((p) => p.x);
    const ys = traced.value.shapes[0].imagePoints.map((p) => p.y);
    expect(Math.min(...xs)).toBeGreaterThan(199);
    expect(Math.max(...xs)).toBeLessThan(601);
    expect(Math.min(...ys)).toBeGreaterThan(149);
    expect(Math.max(...ys)).toBeLessThan(301);
  });

  it('finds no tool in no outlines', () => {
    const traced = traceSceneFromOutlines([], SIZE, null, RAW);
    expect(traced.ok ? null : traced.error.code).toBe('NO_OBJECT');
  });
});

/** A bright card, 171 × 108 px (ID-1's shape), on a dark surface. */
const CARD_BOX = rect(40, 60, 211, 168);

function cardPhoto(): ImageDataLike {
  const width = 360;
  const height = 260;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const v = x >= 40 && x < 211 && y >= 60 && y < 168 ? 235 : 15;
      data[o] = data[o + 1] = data[o + 2] = v;
      data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

describe('referenceBesideOutlines', () => {
  const photo = cardPhoto();
  const found = detectReference(photo);

  it('finds the card in the test photo to begin with', () => {
    expect(found?.kind).toBe('card');
  });

  it('keeps a card that lies beside the tools', () => {
    const tools = [{ contour: rect(250, 40, 300, 200) }];
    expect(referenceBesideOutlines(photo, tools, found).reference?.kind).toBe('card');
  });

  it('drops a card found on a tool, since it was part of that tool', () => {
    // The tool's bulk lies off the card, and a thin arm crosses the card's middle.
    const arm: Point[] = [
      { x: 100, y: 105 },
      { x: 230, y: 105 },
      { x: 230, y: 40 },
      { x: 350, y: 40 },
      { x: 350, y: 220 },
      { x: 230, y: 220 },
      { x: 230, y: 125 },
      { x: 100, y: 125 },
    ];
    expect(referenceBesideOutlines(photo, [{ contour: arm }], found).reference).toBeNull();
  });

  it('rules out a sheet read as a card, with the tools lying on it', () => {
    // Small tools inside the bright quad: a card lies beside the tools, never under them.
    const tools = [{ contour: rect(60, 80, 100, 150) }, { contour: rect(130, 90, 190, 120) }];
    expect(referenceBesideOutlines(photo, tools, found).reference).toBeNull();
  });

  it('keeps a card the service drew as a tool of its own', () => {
    const tools = [{ contour: CARD_BOX }, { contour: rect(250, 40, 300, 200) }];
    expect(referenceBesideOutlines(photo, tools, found).reference?.kind).toBe('card');
  });

  it('keeps a card with only a speck on it, too small to be a tool', () => {
    const tools = [{ contour: rect(100, 100, 105, 105) }, { contour: rect(250, 40, 300, 200) }];
    expect(referenceBesideOutlines(photo, tools, found).reference?.kind).toBe('card');
  });

  it('keeps a card that a tool only touches at its edge', () => {
    // The tool crosses the card's right edge, but neither lies on the other.
    const tools = [{ contour: rect(200, 40, 330, 200) }];
    expect(referenceBesideOutlines(photo, tools, found).reference?.kind).toBe('card');
  });

  it('drops the card the service drew when a tool on it rules the card out', () => {
    const onCard = { contour: rect(60, 80, 100, 150) };
    const beside = referenceBesideOutlines(photo, [{ contour: CARD_BOX }, onCard], found);
    expect(beside.reference).toBeNull();
    expect(beside.outlines).toEqual([onCard]);
  });

  it('passes any other reference through', () => {
    const tools = [{ contour: rect(30, 50, 330, 180) }];
    expect(referenceBesideOutlines(photo, tools, ruler).reference).toBe(ruler);
    expect(referenceBesideOutlines(photo, tools, null).reference).toBeNull();
  });
});
