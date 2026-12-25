import type { SnowLayer } from './snowField';
import { buildSnowField } from './snowField';

const buffersOf = ({ position, index, slope, light, depth, late, near }: SnowLayer) =>
  [position, index, slope, light, depth, late, near].map(({ buffer }) => buffer as ArrayBuffer);

self.addEventListener('message', ({ data }: MessageEvent<Float32Array>) => {
  const field = buildSnowField(data);
  self.postMessage(field, { transfer: field?.layers.flatMap(buffersOf) ?? [] });
});
