/** The baseplate page's view shortcuts: the same keys as in the bin designer. */

import { useEffect } from 'react';
import type { PreviewKeyActions } from '@/shared/components/preview/previewKeys';
import { runPreviewKey } from '@/shared/components/preview/previewKeys';
import { isFormControlTarget, isTextEntryTarget } from '@/shared/utils/formControlTarget';

export function useBaseplateKeyboard({
  onCameraPreset,
  onResetView,
  onFitView,
  onToggleWireframe,
  onToggleXray,
  onToggleCut,
  onToggleProjection,
}: PreviewKeyActions): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextEntryTarget(e.target) || isFormControlTarget(e.target)) return;
      runPreviewKey(e, {
        onCameraPreset,
        onResetView,
        onFitView,
        onToggleWireframe,
        onToggleXray,
        onToggleCut,
        onToggleProjection,
      });
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    onCameraPreset,
    onResetView,
    onFitView,
    onToggleWireframe,
    onToggleXray,
    onToggleCut,
    onToggleProjection,
  ]);
}
