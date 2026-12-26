/** Keyboard shortcuts of the Workshop scene: nudge, rotate, copy and paste, delete, fine snap. */
import { useCallback, useEffect } from 'react';
import type { RefObject } from 'react';
import { useThree } from '@react-three/fiber';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { collectAssemblyIds } from '@/features/bin-designer/utils/assemblyTree';
import { isTextEntryTarget } from '@/shared/utils/formControlTarget';
import { focusOwnsKeys } from '../panel/CutoutsSection/handlers/keyboardHandler';
import { FINE_SNAP_MM } from './workshopPlacement';

/** Select all, copy, paste and duplicate, each with Ctrl or Cmd. */
const PART_CHORD_KEYS: ReadonlySet<string> = new Set('acvd');

interface WorkshopKeyboardOptions {
  /** Where the pointer rests on a surface, in the store frame (mm). */
  readonly hoverRef: RefObject<{ x: number; y: number } | null>;
  readonly setFineSnap: (fine: boolean) => void;
}

export function useWorkshopKeyboard({ hoverRef, setFineSnap }: WorkshopKeyboardOptions): void {
  const invalidate = useThree((s) => s.invalidate);
  const getThree = useThree((s) => s.get);

  /** Arrow-key direction in the ground plane, snapped to the world axis the
   *  camera is most nearly facing, so "up" always moves away from the viewer. */
  const cameraForward = useCallback((): { x: number; y: number } => {
    const three = getThree();
    const camera = three.camera;
    const controls = three.controls as { target?: { x: number; y: number } } | null;
    const tx = controls?.target?.x ?? 0;
    const ty = controls?.target?.y ?? 0;
    const fx = tx - camera.position.x;
    const fy = ty - camera.position.y;
    if (Math.abs(fx) >= Math.abs(fy)) return { x: Math.sign(fx) || 1, y: 0 };
    return { x: 0, y: Math.sign(fy) || 1 };
  }, [getThree]);

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') setFineSnap(true);
      const store = useDesignerStore.getState();
      if (e.key === 'Escape' && !e.defaultPrevented && store.ui.workshopPendingPartType) {
        store.setWorkshopPendingPartType(null);
        invalidate();
        return;
      }
      // The camera's R shortcut can run first. It prevents the default, but leaves the key to a selection.
      const isRotateKey = e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (e.defaultPrevented && !isRotateKey) return;
      // A clicked picker or switch keeps the focus but has no use for a chord, so only a text field stops one.
      const isPartChord = (e.ctrlKey || e.metaKey) && PART_CHORD_KEYS.has(e.key.toLowerCase());
      if (isPartChord ? isTextEntryTarget(e.target) : focusOwnsKeys(e.target)) return;
      const selection = store.ui.selectedAssemblyPartIds;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        const currentStructure = store.structure;
        if (currentStructure?.kind !== 'assembly') return;
        e.preventDefault();
        // Whole tree, not just roots — children tint too; group operations
        // reduce to top-level members themselves.
        store.setSelectedAssemblyPartIds(collectAssemblyIds(currentStructure.parts));
        invalidate();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (selection.length === 0) return;
        e.preventDefault();
        store.copyAssemblyParts(selection);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (store.ui.workshopClipboardCount === 0) return;
        e.preventDefault();
        // Paste under the pointer when it rests on a surface; beside the
        // source otherwise.
        store.pasteAssemblyParts(hoverRef.current ?? undefined);
        invalidate();
        return;
      }
      if (e.key === 'Escape' && selection.length > 0) {
        store.setSelectedAssemblyPartId(null);
        invalidate();
        return;
      }
      if (selection.length === 0) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        store.removeAssemblyParts(selection);
        invalidate();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        store.duplicateAssemblyParts(selection);
        invalidate();
        return;
      }
      if (isRotateKey) {
        store.rotateAssemblyPartsWorld(selection, 90);
        invalidate();
        return;
      }
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.altKey ? FINE_SNAP_MM : store.ui.workshopSnapMm;
        const forward = cameraForward();
        // Screen-right is the ground forward rotated -90° (Z-up, CCW+).
        const right = { x: forward.y, y: -forward.x };
        const dir =
          e.key === 'ArrowUp'
            ? forward
            : e.key === 'ArrowDown'
              ? { x: -forward.x, y: -forward.y }
              : e.key === 'ArrowRight'
                ? right
                : { x: -right.x, y: -right.y };
        store.nudgeAssemblyPartsWorld(selection, dir.x * step, dir.y * step);
        invalidate();
      }
    };
    const up = (e: KeyboardEvent): void => {
      if (e.key === 'Alt') setFineSnap(false);
    };
    // Alt+Tab never sends the keyup.
    const blur = (): void => setFineSnap(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [cameraForward, hoverRef, invalidate, setFineSnap]);
}
