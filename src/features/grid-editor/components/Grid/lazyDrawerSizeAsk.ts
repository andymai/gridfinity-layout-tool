import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

export const LazyDrawerSizeAsk = lazyWithRetry(() =>
  import('@/features/grid-editor/components/Grid/DrawerSizeCard').then(namedExport('DrawerSizeAsk'))
);
