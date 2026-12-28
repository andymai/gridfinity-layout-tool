import { useState } from 'react';
import { DialogMountBoundary } from '@/shared/components/BackgroundMountBoundary';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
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
  // The boundary keeps its error, so the next open needs a new one.
  const closeFailure = () => {
    setMounted(false);
    onClose();
  };
  return (
    <DialogMountBoundary
      mountName={`LazyDrawerDialog:${dialog}`}
      loading={<LoadingFallback variant="overlay" />}
      isOpen={open}
      onClose={closeFailure}
    >
      <Dialog open={open} onClose={onClose} />
    </DialogMountBoundary>
  );
}
