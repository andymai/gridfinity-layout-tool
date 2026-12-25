import type { SnowLayer } from './snowField';
import { buildSnowField } from './snowField';

const buffersOf = ({ heights, ...points }: SnowLayer): ArrayBuffer[] => {
  const { position, index, slope, light, depth, late, near } = points;
  const drawn = [position, index, slope, light, depth, late, near];
  const solid = heights
    ? [heights.top, heights.depth, heights.late, heights.melted, heights.cells]
    : [];
  return [...drawn, ...solid].map(({ buffer }) => buffer as ArrayBuffer);
};

self.addEventListener('message', ({ data }: MessageEvent<Float32Array>) => {
  const field = buildSnowField(data);
  self.postMessage(field, { transfer: field?.layers.flatMap(buffersOf) ?? [] });
});
