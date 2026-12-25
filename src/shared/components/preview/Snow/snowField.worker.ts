import type { SnowLayer } from './snowField';
import { buildSnowField } from './snowField';

const buffersOf = ({ heights, ...drawn }: SnowLayer): ArrayBuffer[] => {
  const solid = heights
    ? [heights.top, heights.depth, heights.late, heights.melted, heights.lack, heights.cells]
    : [];
  return [...Object.values(drawn), ...solid].map(({ buffer }) => buffer as ArrayBuffer);
};

self.addEventListener('message', ({ data }: MessageEvent<Float32Array>) => {
  const field = buildSnowField(data);
  self.postMessage(field, { transfer: field?.layers.flatMap(buffersOf) ?? [] });
});
