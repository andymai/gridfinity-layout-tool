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
import { cutoutToPolygon } from '../booleanGeometry';
import { trapezoidRing } from '@/shared/utils/cutoutOutline';
import { RENDER_ORDER } from './constants';
import { useHighlight } from './highlight';

interface FitCueOverlay3DProps {
  readonly cutout: Cutout;
  readonly cue: Exclude<FitCue, null>;
}

export function FitCueOverlay3D({ cutout, cue }: FitCueOverlay3DProps) {
  const { accent } = useHighlight();
  const lineObj = useMemo(() => {
    // Clearance adds `clearance` to each bbox dimension; the chamfer's top rim
    // flares by `2·chamfer`. Expand about the cutout center so the cue is
    // concentric with the drawn nominal outline.
    const isClearance = cue === 'clearance';
    const expand = isClearance ? (cutout.clearance ?? 0) : 2 * (cutout.chamferWidth ?? 0);
    if (expand <= 0.001 || cutout.shape === 'path') return null;

    // Polygon clearance scales width proportionally with depth so the shape
    // stays regular — matching the generator (cutoutBuilder). Other cases add
    // `expand` to both axes.
    const depth = cutout.depth + expand;
    const width =
      isClearance && cutout.shape === 'polygon' && cutout.depth > 0
        ? cutout.width * (depth / cutout.depth)
        : cutout.width + expand;

    const expanded: Cutout = {
      ...cutout,
      x: cutout.x - (width - cutout.width) / 2,
      y: cutout.y - (depth - cutout.depth) / 2,
      width,
      depth,
    };
    // A trapezoid's edges each move out by half the expansion, which changes
    // its taper, so it is not its box scaled.
    const ring =
      cutout.shape === 'trapezoid'
        ? trapezoidRing(cutout, expand / 2)
        : cutoutToPolygon(expanded)?.[0];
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
