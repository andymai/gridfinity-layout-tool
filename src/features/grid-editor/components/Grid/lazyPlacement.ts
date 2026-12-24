import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

export const LazyPlacementLayer = lazyWithRetry(() =>
  import('./PlacementLayer').then(namedExport('PlacementLayer'))
);

export const LazyPlacementBar = lazyWithRetry(() =>
  import('./PlacementBar').then(namedExport('PlacementBar'))
);
