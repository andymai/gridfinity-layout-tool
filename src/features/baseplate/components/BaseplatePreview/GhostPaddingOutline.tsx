/**
 * Ghost outline of the target baseplate while its mesh regenerates.
 *
 * On an edit, the outline snaps to the new padding at once and the mesh catches
 * up. On the first build of a plate with no draft (a shaped one), it is the only
 * sign of the plate, so it shows with or without padding.
 */

import { useMemo, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree, useFrame } from '@react-three/fiber';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { useSettingsStore } from '@/core/store';
import { usePreviewColors } from '@/shared/components/preview/usePreviewColors';
import { useShownBackdrop } from '@/shared/components/preview/usePreviewBackgroundSwatch';
import { sceneHighlight } from '@/shared/utils/sceneHighlight';
import { ghostOutlinePositions, type GhostPlate } from './ghostOutlinePositions';

const GHOST_OPACITY = 0.85;
const LINE_WIDTH = 2;

interface GhostPaddingOutlineProps extends GhostPlate {
  readonly isGenerating: boolean;
  /** No mesh is on screen yet, so the outline stands in for the plate. */
  readonly isFirstBuild: boolean;
}

export function GhostPaddingOutline({
  width,
  depth,
  gridUnitMm,
  gridUnitMmY,
  paddingLeft,
  paddingRight,
  paddingFront,
  paddingBack,
  outline,
  isGenerating,
  isFirstBuild,
}: GhostPaddingOutlineProps) {
  const { invalidate, size } = useThree();
  const { labelColor } = usePreviewColors();
  const backdrop = useShownBackdrop();
  const ghostColor = useSettingsStore((s) =>
    sceneHighlight(s.settings.baseplateFilamentColor, backdrop)
  );
  const lineRef = useRef<LineSegments2 | null>(null);
  const materialRef = useRef<LineMaterial | null>(null);

  const canvasWidth = size.width;
  const canvasHeight = size.height;

  const hasPadding = paddingLeft > 0 || paddingRight > 0 || paddingFront > 0 || paddingBack > 0;
  const shouldShow = isGenerating && (hasPadding || isFirstBuild);
  const color = isFirstBuild ? labelColor : ghostColor;

  const geometry = useMemo(() => {
    if (!shouldShow) return null;
    const geo = new LineSegmentsGeometry();
    geo.setPositions(
      ghostOutlinePositions({
        width,
        depth,
        gridUnitMm,
        gridUnitMmY,
        paddingLeft,
        paddingRight,
        paddingFront,
        paddingBack,
        outline,
      })
    );
    return geo;
  }, [
    shouldShow,
    width,
    depth,
    gridUnitMm,
    gridUnitMmY,
    paddingLeft,
    paddingRight,
    paddingFront,
    paddingBack,
    outline,
  ]);

  const material = useMemo(() => {
    if (!shouldShow) return null;

    return new LineMaterial({
      color: new THREE.Color(color).getHex(),
      linewidth: LINE_WIDTH,
      transparent: true,
      opacity: GHOST_OPACITY,
      depthTest: true,
      resolution: new THREE.Vector2(canvasWidth, canvasHeight),
    });
  }, [shouldShow, color, canvasWidth, canvasHeight]);

  useEffect(() => {
    materialRef.current = material;
  }, [material]);

  // Update resolution on resize
  useFrame(() => {
    if (materialRef.current) {
      materialRef.current.resolution.set(canvasWidth, canvasHeight);
    }
  });

  useEffect(() => {
    return () => {
      geometry?.dispose();
      material?.dispose();
    };
  }, [geometry, material]);

  useEffect(() => {
    if (geometry && material) invalidate();
  }, [geometry, material, invalidate]);

  const lineSegments = useMemo(() => {
    if (!geometry || !material) return null;
    return new LineSegments2(geometry, material);
  }, [geometry, material]);

  if (!lineSegments) return null;

  return <primitive ref={lineRef} object={lineSegments} position={[0, 0, 0.1]} renderOrder={3} />;
}
