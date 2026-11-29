/**
 * Outlines a cleanup can stray inside: tools photographed and traced the way
 * the app traces them, and hand-made rings with noise, teeth, spikes, slants
 * and islands. Seeded, so every run sees the same ones.
 */

import { isOk } from '@/core/result';
import { traceScene, type SceneReference } from '@/shared/scanTrace';
import { renderPhoto, type Layer, type Rgb } from '@/shared/scanTrace/testing/syntheticPhoto';
import type { Region } from '../mirror';
import type { Pt } from '../runs';

/** mulberry32: the same outlines on every run. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `corners` walked a point every `step` mm, each point thrown off by up to `wobble` mm. */
function jagged(corners: readonly Pt[], step: number, wobble: number, rand: () => number): Pt[] {
  return corners.flatMap((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    return Array.from({ length: n }, (_, k) => ({
      x: a.x + ((b.x - a.x) * k) / n + wobble * (2 * rand() - 1),
      y: a.y + ((b.y - a.y) * k) / n + wobble * (2 * rand() - 1),
    }));
  });
}

/** A lumpy blob round `c`, its radius `r` give or take a fifth, with a rough edge. */
function blob(c: Pt, r: number, rand: () => number): Pt[] {
  const lumps = Array.from({ length: 4 }, (_, k) => ({
    k: k + 2,
    a: (0.12 * rand()) / (k + 1),
    phase: 2 * Math.PI * rand(),
  }));
  const n = Math.round((2 * Math.PI * r) / 0.25);
  return Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * i) / n;
    const radius =
      r * (1 + lumps.reduce((s, l) => s + l.a * Math.sin(l.k * t + l.phase), 0)) +
      0.12 * (2 * rand() - 1);
    return { x: c.x + radius * Math.cos(t), y: c.y + radius * Math.sin(t) };
  });
}

const turned = (points: readonly Pt[], deg: number): Pt[] => {
  const a = (deg * Math.PI) / 180;
  return points.map((p) => ({
    x: p.x * Math.cos(a) - p.y * Math.sin(a),
    y: p.x * Math.sin(a) + p.y * Math.cos(a),
  }));
};

const box = (w: number, d: number): Pt[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: d },
  { x: 0, y: d },
];

/** A `width` by `depth` box walked a point every quarter millimetre, each point thrown off by up to `noise` mm. */
export const noisyBox = (width: number, depth: number, noise: number, seed: number): Pt[] =>
  jagged(box(width, depth), 0.25, noise, random(seed));

/** Hand-made outlines a fit can stray inside: noise, teeth, spikes, slants and islands. */
export function handMadeOutlines(): [string, Region][] {
  const rand = random(7);
  const l = [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 15 },
    { x: 15, y: 15 },
    { x: 15, y: 45 },
    { x: 0, y: 45 },
  ];
  const saw: Pt[] = [{ x: 0, y: 0 }];
  for (let x = 1; x < 40; x += 2) saw.push({ x, y: 0.6 }, { x: x + 1, y: 0 });
  saw.push({ x: 40, y: 20 }, { x: 0, y: 20 });
  const star = Array.from({ length: 10 }, (_, i) => {
    const t = (Math.PI * i) / 5;
    const r = i % 2 === 0 ? 30 : 11;
    return { x: r * Math.cos(t), y: r * Math.sin(t) };
  });
  return [
    ['a wobbling L', { outline: jagged(l, 0.25, 0.12, rand), holes: [] }],
    ['a box slanted 4°', { outline: jagged(turned(box(70, 25), 4), 0.25, 0.1, rand), holes: [] }],
    [
      'a box slanted 6.5°',
      { outline: jagged(turned(box(30, 80), -6.5), 0.25, 0.1, rand), holes: [] },
    ],
    ['a sawtooth edge', { outline: jagged(saw, 0.25, 0.05, rand), holes: [] }],
    ['a five-point star', { outline: jagged(star, 0.25, 0.08, rand), holes: [] }],
    ['a lumpy blob', { outline: blob({ x: 0, y: 0 }, 25, rand), holes: [] }],
    [
      'a blob with two islands',
      {
        outline: blob({ x: 0, y: 0 }, 40, rand),
        holes: [blob({ x: -14, y: 0 }, 8, rand), blob({ x: 15, y: 5 }, 6, rand)],
      },
    ],
  ];
}

const WHITE: Rgb = [238, 238, 232];
const STEEL: Rgb = [112, 117, 124];
const RED: Rgb = [200, 60, 40];

function arc(cx: number, cy: number, r: number, from: number, to: number, n = 24): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

const placed = (points: readonly Pt[], angle: number, at: Pt): Pt[] =>
  turned(points, angle).map((p) => ({ x: p.x + at.x, y: p.y + at.y }));

/** Four pixels to the millimetre. */
const RULER: SceneReference = {
  kind: 'ruler',
  ruler: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, lengthMm: 100 },
};

/** Tools photographed and traced the way the app traces them, holes and all. */
export function tracedOutlines(): [string, Region][] {
  const bar = placed(
    [
      ...arc(170, 0, 26, -Math.PI / 2, Math.PI / 2),
      ...arc(-170, 0, 26, Math.PI / 2, 1.5 * Math.PI),
    ],
    17,
    { x: 400, y: 300 }
  );
  const key = placed(
    [
      { x: -180, y: -90 },
      { x: 180, y: -90 },
      { x: 180, y: -50 },
      { x: 40, y: -50 },
      { x: 40, y: -30 },
      { x: 20, y: -30 },
      { x: 20, y: -50 },
      { x: -140, y: -50 },
      { x: -140, y: 110 },
      { x: -180, y: 110 },
    ],
    7,
    { x: 400, y: 300 }
  );
  const wrench: Layer[] = [
    {
      outline: placed(
        [...arc(150, 0, 60, -2.4, 2.4, 48), { x: -200, y: 22 }, { x: -200, y: -22 }],
        -9,
        { x: 400, y: 300 }
      ),
      colour: STEEL,
    },
    { outline: placed(arc(150, 0, 32, 0, 2 * Math.PI, 48), -9, { x: 400, y: 300 }), colour: WHITE },
  ];
  const photos: [string, Layer[]][] = [
    ['a traced bar with round ends', [{ outline: bar, colour: RED }]],
    ['a traced notched key', [{ outline: key, colour: STEEL }]],
    ['a traced ring wrench', wrench],
  ];
  return photos.map(([name, layers]) => {
    const image = renderPhoto({
      width: 800,
      height: 600,
      surface: WHITE,
      layers,
      blur: 1.2,
      noise: 3,
    });
    const scene = traceScene(image, {}, RULER);
    if (!isOk(scene)) throw new Error(scene.error.code);
    const [shape] = scene.value.shapes;
    const region = {
      outline: shape.outputPoints,
      holes: (shape.holes ?? []).map((h) => h.outputPoints),
    };
    return [name, region];
  });
}
