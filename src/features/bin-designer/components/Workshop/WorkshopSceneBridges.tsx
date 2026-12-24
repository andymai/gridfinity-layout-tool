import { useThree } from '@react-three/fiber';
import type { Group } from 'three';
import { Box3, Vector3 } from 'three';
import type { CanvasMoves } from '@/features/bin-designer/components/PreviewCanvas/previewCanvasCamera';
import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { partFootprint } from '@/shared/types/assemblyPlacement';
import { storeToScene, type PlacedPart } from './workshopPlacement';

/** Screen-space rectangle in canvas-relative CSS pixels. */
export interface MarqueeRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export function InvalidateBridge({
  invalidateRef,
}: {
  invalidateRef: RefObject<(() => void) | null>;
}) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidateRef.current = invalidate;
    return () => {
      invalidateRef.current = null;
    };
  }, [invalidate, invalidateRef]);
  return null;
}

/** Projects part centers to canvas pixels so the DOM marquee can pick them. */
export function ScenePickBridge({
  pickRef,
  placements,
  flatFrameRef,
  baseW,
  baseD,
}: {
  pickRef: RefObject<((rect: MarqueeRect) => string[]) | null>;
  placements: PlacedPart[];
  flatFrameRef: RefObject<Group | null>;
  baseW: number;
  baseD: number;
}) {
  const { camera, size } = useThree();
  useEffect(() => {
    pickRef.current = (rect: MarqueeRect): string[] => {
      const point = new Vector3();
      const ids = new Set<string>();
      for (const placed of placements) {
        point.set(
          storeToScene(placed.x, baseW),
          storeToScene(placed.y, baseD),
          (placed.z + placed.topZ) / 2
        );
        flatFrameRef.current?.localToWorld(point);
        point.project(camera);
        const sx = (point.x * 0.5 + 0.5) * size.width;
        const sy = (1 - (point.y * 0.5 + 0.5)) * size.height;
        if (sx >= rect.minX && sx <= rect.maxX && sy >= rect.minY && sy <= rect.maxY) {
          ids.add(placed.selectId);
        }
      }
      return [...ids];
    };
    return () => {
      pickRef.current = null;
    };
  }, [baseD, baseW, camera, flatFrameRef, pickRef, placements, size.height, size.width]);
  return null;
}

/** Half the size of the smallest thing that fills the view. */
const LEAST_RADIUS_MM = 10;

/**
 * Zoom-to-selection: shows the selected parts from the same angle. No selection
 * shows the whole build.
 */
export function FrameSelectionBridge({
  frameRef,
  zoomToFit,
  placements,
  flatFrameRef,
  baseW,
  baseD,
}: {
  frameRef: RefObject<(() => void) | null>;
  zoomToFit: CanvasMoves['zoomToFit'];
  placements: PlacedPart[];
  flatFrameRef: RefObject<Group | null>;
  baseW: number;
  baseD: number;
}) {
  const placementsRef = useRef(placements);
  useEffect(() => {
    placementsRef.current = placements;
  }, [placements]);

  const frame = useCallback((): void => {
    const selection = new Set(useDesignerStore.getState().ui.selectedAssemblyPartIds);
    const all = placementsRef.current;
    const targets = selection.size > 0 ? all.filter((p) => selection.has(p.selectId)) : all;

    const box = new Box3();
    for (const placed of targets) {
      const footprint = partFootprint(placed.node);
      const half = Math.max(footprint.w, footprint.d) / 2;
      const [x, y] = [storeToScene(placed.x, baseW), storeToScene(placed.y, baseD)];
      box.expandByPoint(new Vector3(x - half, y - half, placed.z));
      box.expandByPoint(new Vector3(x + half, y + half, placed.topZ));
    }
    if (box.isEmpty()) {
      box.min.set(-baseW / 2, -baseD / 2, 10);
      box.max.set(baseW / 2, baseD / 2, 10);
    }
    const radius = box.getSize(new Vector3()).length() / 2;
    if (radius < LEAST_RADIUS_MM) {
      const side = LEAST_RADIUS_MM / Math.sqrt(3);
      const center = box.getCenter(new Vector3());
      box.setFromCenterAndSize(center, new Vector3(2 * side, 2 * side, 2 * side));
    }
    if (flatFrameRef.current) box.applyMatrix4(flatFrameRef.current.matrixWorld);
    zoomToFit(box);
  }, [baseD, baseW, flatFrameRef, zoomToFit]);

  useEffect(() => {
    frameRef.current = frame;
    return () => {
      frameRef.current = null;
    };
  }, [frame, frameRef]);

  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if (e.key !== 'f' && e.key !== 'F') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      frame();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [frame]);

  return null;
}
