import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

// The pen editor and its SVG and DXF import load on first open, out of the startup chunk.
export const LazyPenShapeDialog = lazyWithRetry(() =>
  import('./PenShapeDialog').then(namedExport('PenShapeDialog'))
);
