/**
 * Live outline of the wall captions in the 3D preview.
 *
 * Runs the SAME solver the worker runs (`@/shared/utils/wallTextPlan`) against
 * the same font buffers, so anchoring, size, tracking, case and line breaking
 * are shown exactly as they will be cut. That is the whole point of having
 * moved the solver into `shared/`: a preview that re-derived any of it would
 * agree with the print only until one side changed.
 *
 * Drawn as outlines rather than filled glyphs, deliberately. Filling would mean
 * deciding which contours are counters, which is real work for no gain here,
 * and an outline reads as a preview rather than as finished geometry.
 */

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { wallTextFonts } from '@/features/bin-designer/utils/designWallText';
import { buildWallTextOutline } from './wallTextOutline';
import { useTypeMeasurer } from '@/shared/hooks/useTypeMeasurer';

const GHOST_COLOR = '#22d3ee';
const GHOST_OPACITY = 0.75;

export function GhostSurfaceText() {
  const { invalidate } = useThree();
  const params = useDisplayedDesigner(useShallow((s) => s.params));
  const generationStatus = useDisplayedDesigner((s) => s.generation.status);

  const measurer = useTypeMeasurer(wallTextFonts(params));

  const geometry = useMemo(
    () => (measurer ? buildWallTextOutline(params, measurer) : null),
    [params, measurer]
  );

  // Allocated only alongside geometry: a design with no wall text should cost
  // no GPU resource at all, and the overlay is absent far more often than not.
  const material = useMemo(
    () =>
      geometry
        ? new THREE.LineBasicMaterial({
            color: GHOST_COLOR,
            transparent: true,
            opacity: GHOST_OPACITY,
            depthTest: true,
          })
        : null,
    [geometry]
  );

  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => material?.dispose(), [material]);
  useEffect(() => {
    if (geometry) invalidate();
  }, [geometry, invalidate]);

  // Shown while the mesh is being rebuilt, matching the other ghosts: once the
  // real geometry lands it is the better answer and the outline would only
  // double it.
  if (!geometry || !material || generationStatus !== 'generating') return null;
  return <lineSegments geometry={geometry} material={material} />;
}
