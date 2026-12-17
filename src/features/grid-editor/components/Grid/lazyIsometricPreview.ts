import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

// The 3D preview carries three.js, so it loads on first use.
export const IsometricPreview = lazyWithRetry(() =>
  import('./IsometricPreview').then(namedExport('IsometricPreview'))
);
