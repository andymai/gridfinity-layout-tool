import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

// One file for both. The layer reports a file that does not load, and without the bar a touch user could not end placement.
const loadPlacement = () => import('./placementParts');

export const LazyPlacementLayer = lazyWithRetry(() =>
  loadPlacement().then(namedExport('PlacementLayer'))
);

export const LazyPlacementBar = lazyWithRetry(() =>
  loadPlacement().then(namedExport('PlacementBar'))
);
