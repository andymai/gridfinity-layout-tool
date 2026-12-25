import type { SnowField, SnowLayer } from './snowField';
import { buildSnowField } from './snowField';

const inLayer = ({ position, index, slope, light, depth, late, near, cells }: SnowLayer) => [
  position,
  index,
  slope,
  light,
  depth,
  late,
  near,
  ...(cells ? [cells] : []),
];

const buffersOf = ({ layers, floor: { top, depth, late } }: SnowField) =>
  [...layers.flatMap(inLayer), top, depth, late].map(({ buffer }) => buffer as ArrayBuffer);

self.addEventListener('message', ({ data }: MessageEvent<Float32Array>) => {
  const field = buildSnowField(data);
  self.postMessage(field, { transfer: field ? buffersOf(field) : [] });
});
