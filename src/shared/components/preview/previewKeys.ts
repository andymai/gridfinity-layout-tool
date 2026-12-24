import { SHORTCUTS } from '@/core/constants';
import type { CameraPreset } from '@/shared/utils/cameraPresets';

/** The view shortcuts that every 3D preview of a print has. */
export interface PreviewKeyActions {
  readonly onCameraPreset: (preset: CameraPreset) => void;
  readonly onResetView: () => void;
  /** Absent on a canvas with its own fit. */
  readonly onFitView?: () => void;
  readonly onToggleWireframe: () => void;
  readonly onToggleXray: () => void;
  /** Absent on a canvas with no cut view. */
  readonly onToggleCut?: () => void;
  readonly onToggleProjection: () => void;
}

export const PRESET_KEYS: Readonly<Record<CameraPreset, string>> = {
  front: '1',
  side: '2',
  top: '3',
  isometric: '4',
};
const PRESETS: readonly CameraPreset[] = ['front', 'side', 'top', 'isometric'];

/** Runs the shortcut that a key press stands for. The caller has ruled out typing and modifiers. */
export function runPreviewKey(e: KeyboardEvent, actions: PreviewKeyActions): void {
  const preset = PRESETS.find((name) => PRESET_KEYS[name] === e.key);
  const byKey: Readonly<Record<string, (() => void) | undefined>> = {
    r: actions.onResetView,
    [SHORTCUTS.FIT_VIEW]: actions.onFitView,
    w: actions.onToggleWireframe,
    [SHORTCUTS.TOGGLE_XRAY]: actions.onToggleXray,
    [SHORTCUTS.TOGGLE_CUT]: actions.onToggleCut,
    [SHORTCUTS.TOGGLE_PROJECTION]: actions.onToggleProjection,
  };
  const run = preset ? () => actions.onCameraPreset(preset) : byKey[e.key.toLowerCase()];
  if (!run) return;
  e.preventDefault();
  run();
}
