import type { ImageDataLike, Point } from '../types';
import { pointInPolygon } from '@/shared/utils/polygon';

// The tilted card scene of traceScene.test.ts: a card and an L-shaped tool, 25 x 45 mm.
const F = 600;
const CENTRE = { x: 180, y: 130 };
const DIST = 520;
const tilt = { x: 0.32, y: 0.2 };
const cam = (x: number, y: number): Point => {
  const [cx, sx, cy, sy] = [Math.cos(tilt.x), Math.sin(tilt.x), Math.cos(tilt.y), Math.sin(tilt.y)];
  const xc = cy * x;
  const yc = sx * sy * x + cx * y;
  const zc = -cx * sy * x + sx * y + DIST;
  return { x: (F * xc) / zc + CENTRE.x, y: (F * yc) / zc + CENTRE.y };
};
const project = (points: readonly Point[]): Point[] => points.map((p) => cam(p.x, p.y));
const CARD_MM: Point[] = [
  { x: -42.8, y: -26.99 },
  { x: 42.8, y: -26.99 },
  { x: 42.8, y: 26.99 },
  { x: -42.8, y: 26.99 },
];
const TOOL_MM: Point[] = [
  { x: 60, y: -22 },
  { x: 85, y: -22 },
  { x: 85, y: -7 },
  { x: 70, y: -7 },
  { x: 70, y: 23 },
  { x: 60, y: 23 },
];

export function cardScene(withCard: boolean): ImageDataLike {
  const [width, height] = [360, 260];
  const card = project(CARD_MM);
  const tool = project(TOOL_MM);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const here = { x, y };
      const v =
        withCard && pointInPolygon(here, card) ? 235 : pointInPolygon(here, tool) ? 150 : 15;
      const o = (y * width + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = v;
      data[o + 3] = 255;
    }
  }
  return { width, height, data };
}

/** The tool's true edge in the image's pixels. */
export const toolEdge = (): Point[] => project(TOOL_MM);
