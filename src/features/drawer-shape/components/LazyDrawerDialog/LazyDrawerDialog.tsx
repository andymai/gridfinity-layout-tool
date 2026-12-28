import { Suspense, useState } from 'react';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
import { PanelErrorBoundary } from '@/shared/components/PanelErrorBoundary';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';

// One file for the three dialogs, so the first open of any of them loads all.
const dialog = (name: 'CornerCutsDialog' | 'PenShapeDialog' | 'ShapeEditorDialog') =>
  lazyWithRetry(() => import('../drawerDialogs').then(namedExport(name)));

const DIALOGS = {
  cells: dialog('ShapeEditorDialog'),
  corners: dialog('CornerCutsDialog'),
  pen: dialog('PenShapeDialog'),
};

interface LazyDrawerDialogProps {
  dialog: keyof typeof DIALOGS;
  open: boolean;
  onClose: () => void;
}

/** Mounts a drawer shape dialog on its first open, and keeps it so that it keeps its state. */
export function LazyDrawerDialog({ dialog, open, onClose }: LazyDrawerDialogProps) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  const Dialog = DIALOGS[dialog];
  return (
    <PanelErrorBoundary panelName="Drawer shape">
      <Suspense fallback={<LoadingFallback variant="overlay" />}>
        <Dialog open={open} onClose={onClose} />
      </Suspense>
    </PanelErrorBoundary>
  );
}
