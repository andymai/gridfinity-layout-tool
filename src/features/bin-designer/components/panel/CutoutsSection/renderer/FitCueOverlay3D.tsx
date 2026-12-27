/**
 * Dashed footprint cue for insertion fit. The 2D editor shows a cutout at its
 * nominal size, but the worker enlarges it by `clearance` (and flares the top
 * by `chamfer`). While the user drags one of those fields, this overlays the
 * true cut footprint as a dashed accent outline so the otherwise-invisible
 * effect is legible.
 */

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Cutout } from '@/features/bin-designer/types';
import type { FitCue } from '../cutoutSectionVisibility';
import { RENDER_ORDER } from './constants';
import { fitCueRing } from './fitCueRing';
import { useHighlight } from './highlight';

interface FitCueOverlay3DProps {
  readonly cutout: Cutout;
  readonly cue: Exclude<FitCue, null>;
}

export function FitCueOverlay3D({ cutout, cue }: FitCueOverlay3DProps) {
  const { accent } = useHighlight();
  const lineObj = useMemo(() => {
    const ring = fitCueRing(cutout, cue);
    if (!ring) return null;

    const pts = ring.map(([x, y]) => new THREE.Vector3(x, y, 0.05));
    if (pts.length === 0) return null;
    pts.push(pts[0].clone());

    const geometry = new THREE.BufferGeometry().setFromPoints(pts);
    const material = new THREE.LineDashedMaterial({
      color: accent,
      dashSize: 1.5,
      gapSize: 1,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    const line = new THREE.Line(geometry, material);
    line.computeLineDistances();
    line.renderOrder = RENDER_ORDER.DRAWING_PREVIEW;
    return line;
  }, [cutout, cue, accent]);

  // r3f does not dispose replaced <primitive> objects — release the geometry +
  // material when the line changes (every slider tick) or on unmount.
  useEffect(() => {
    return () => {
      lineObj?.geometry.dispose();
      (lineObj?.material as THREE.Material | undefined)?.dispose();
    };
  }, [lineObj]);

  if (!lineObj) return null;
  return <primitive object={lineObj} />;
}
