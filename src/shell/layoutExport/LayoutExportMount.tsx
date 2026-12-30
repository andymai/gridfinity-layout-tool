import { useShallow } from 'zustand/react/shallow';
import { useViewStore } from '@/core/store/view';
import { DialogMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

const LayoutExportDialog = lazyWithRetry(() =>
  import('@/shell/layoutExport').then(namedExport('LayoutExportDialog'))
);

/** The export window of the open layout. Each shell of the layout editor mounts it once. */
export function LayoutExportMount() {
  const { layoutExportOpen, setLayoutExportOpen } = useViewStore(
    useShallow((s) => ({
      layoutExportOpen: s.layoutExportOpen,
      setLayoutExportOpen: s.setLayoutExportOpen,
    }))
  );
  if (!layoutExportOpen) return null;
  const close = (): void => setLayoutExportOpen(false);
  return (
    <DialogMountBoundary
      mountName="LayoutExportDialog"
      loading={<LoadingFallback variant="overlay" />}
      onClose={close}
    >
      <LayoutExportDialog open onClose={close} />
    </DialogMountBoundary>
  );
}
