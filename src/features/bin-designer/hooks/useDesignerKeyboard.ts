/**
 * Keyboard shortcuts for the bin designer preview.
 * Keys 1-4: Camera presets, R: Reset, F: Fit, W: Wireframe, X: X-ray, S: Cut view, P: Projection.
 */

import { useEffect } from 'react';
import { SHORTCUTS } from '@/core/constants';
import { isFormControlTarget, isTextEntryTarget } from '@/shared/utils/formControlTarget';
import type { PreviewKeyActions } from '@/shared/components/preview/previewKeys';
import { runPreviewKey } from '@/shared/components/preview/previewKeys';
import { isKeyClaimed } from '../utils/keyClaims';

interface UseDesignerKeyboardOptions extends PreviewKeyActions {
  onUndo: () => void;
  onRedo: () => void;
  onToolSwitch?: () => void;
}

/**
 * Register global keyboard shortcuts for designer controls.
 *
 * Supported shortcuts:
 * - Number keys 1–4: switch camera preset (front, side, top, isometric)
 * - R / r: reset the view
 * - F / f: fit the model to the view
 * - W / w: toggle wireframe
 * - X / x: toggle X-ray
 * - S / s: toggle the cut view
 * - P / p: toggle projection (perspective ↔ orthographic)
 * - Ctrl/Cmd+Z: undo
 * - Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z: redo
 */
export function useDesignerKeyboard({
  onCameraPreset,
  onResetView,
  onFitView,
  onToggleWireframe,
  onToggleXray,
  onToggleCut,
  onToggleProjection,
  onUndo,
  onRedo,
  onToolSwitch,
}: UseDesignerKeyboardOptions): void {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTextEntryTarget(e.target) || isKeyClaimed(e)) return;
      // Ctrl+Alt is AltGr on some keyboards, which types a character.
      if (e.altKey && isFormControlTarget(e.target)) return;

      // Handle undo/redo (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z)
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'z' && !e.shiftKey) {
          e.preventDefault();
          onUndo();
          return;
        }
        if (e.key === 'y' || (e.key === 'z' && e.shiftKey) || (e.key === 'Z' && e.shiftKey)) {
          e.preventDefault();
          onRedo();
          return;
        }
        return;
      }

      // A focused switch or slider keeps its plain keys (arrows, Space).
      if (e.altKey || isFormControlTarget(e.target)) return;

      // Tool switch (Shift+D) — toggle to Grid Editor
      if (e.key === SHORTCUTS.TOOL_SWITCH && e.shiftKey && onToolSwitch) {
        e.preventDefault();
        onToolSwitch();
        return;
      }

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
    onUndo,
    onRedo,
    onToolSwitch,
  ]);
}
