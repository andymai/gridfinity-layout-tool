/**
 * Renders ghost handle hole outlines in the 3D preview during mesh regeneration.
 *
 * Shows translucent cyan rectangles on wall faces where handle holes will be cut.
 * Position math mirrors handleBuilder.ts buildHandleHoles.
 */

import { baseWallHeight } from '@/shared/printSettings/gridfinityGeometry';
import { useMemo } from 'react';
import { baseFloorZ } from '@/features/bin-designer/utils/binDimensions';
import * as THREE from 'three';
import { useGhostMeshMaterial } from '../useGhostMeshMaterial';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import { computeInteriorHeight } from '@/shared/utils/scoopCalculations';
import {
  buildHandleWallDefs,
  computeHandleHoleGeometry,
  computeWallHandleSegments,
} from '@/shared/utils/handleCutoutClip';
import { computeMultiHandleOffsets } from '@/shared/utils/handleLayout';
import { getSlotFreeWalls, isSlottedBody } from '@/shared/utils/slotFreeWalls';

const GHOST_COLOR = '#22d3ee';
const GHOST_OPACITY = 0.4;

export function GhostHandles() {
  const {
    width,
    depth,
    height,
    gridUnitMm,
    gridUnitMmY,
    heightUnitMm,
    wallThickness,
    style,
    slotConfig,
    handles,
    label,
    base,
    cellMask,
    lid,
    wallConfig,
    generationStatus,
  } = useDisplayedDesigner(
    useShallow((s) => ({
      width: s.params.width,
      depth: s.params.depth,
      height: s.params.height,
      gridUnitMm: s.params.gridUnitMm,
      gridUnitMmY: s.params.gridUnitMmY,
      heightUnitMm: s.params.heightUnitMm,
      wallThickness: s.params.wallThickness,
      style: s.params.style,
      slotConfig: s.params.slotConfig,
      handles: s.params.handles,
      label: s.params.label,
      base: s.params.base,
      cellMask: s.params.cellMask,
      lid: s.params.lid,
      wallConfig: s.params.walls,
      generationStatus: s.generation.status,
    }))
  );

  const outerW = width * gridUnitMm - GRIDFINITY.TOLERANCE;
  const outerD = depth * (gridUnitMmY ?? gridUnitMm) - GRIDFINITY.TOLERANCE;
  const innerW = outerW - 2 * wallThickness;
  const innerD = outerD - 2 * wallThickness;
  const totalH = height * heightUnitMm;
  const wallHeight = baseWallHeight(base, totalH);
  const hasLip = base.stackingLip;
  const interiorHeight = computeInteriorHeight(wallHeight, hasLip, GRIDFINITY.LIP_SMALL_TAPER);

  const shouldShow = handles.enabled && style !== 'solid' && generationStatus === 'generating';

  const geometry = useMemo(() => {
    if (!shouldShow) return null;

    const wallDefs = buildHandleWallDefs(innerW, innerD);
    const matrices: THREE.Matrix4[] = [];
    const isSlotted = isSlottedBody({ style, base });
    const slotFreeWalls = getSlotFreeWalls({ style, slotConfig });

    for (const wall of wallDefs) {
      const side = handles[wall.side];
      if (!side.enabled) continue;
      if (wall.side === 'back' && label.enabled) continue;
      if (isSlotted && !slotFreeWalls[wall.side]) continue;

      // Resolve per-side overrides
      const sideWidth = side.width ?? handles.width;
      const sideHeight = side.height ?? handles.height;

      // Compute vertical geometry per-side (matches handleBuilder)
      const { effectiveHeight } = computeHandleHoleGeometry(
        interiorHeight,
        sideHeight,
        handles.verticalPosition
      );
      if (effectiveHeight < 1) continue;

      const wallCutout = wallConfig.enabled ? wallConfig[wall.side] : undefined;
      const segments = computeWallHandleSegments(
        wall.wallSpan,
        sideWidth,
        wallThickness,
        wallCutout
      );
      if (!segments) continue;

      // Multi-handle offsets
      const handleWidthMm = wall.wallSpan * (sideWidth / 100);
      const offsets = computeMultiHandleOffsets(handles.count, wall.wallSpan, handleWidthMm);

      for (const handleOffset of offsets) {
        for (const seg of segments) {
          const matrix = new THREE.Matrix4();
          const scaleMatrix = new THREE.Matrix4().makeScale(seg.width, 1, effectiveHeight);

          const angle = (wall.rotateZ * Math.PI) / 180;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const worldX = wall.x + (seg.offset + handleOffset) * cos;
          const worldY = wall.y + (seg.offset + handleOffset) * sin;

          const rotateMatrix = new THREE.Matrix4().makeRotationZ(angle);
          const translateMatrix = new THREE.Matrix4().makeTranslation(worldX, worldY, 0);

          matrix.multiplyMatrices(translateMatrix, rotateMatrix);
          matrix.multiply(scaleMatrix);
          matrices.push(matrix);
        }
      }
    }

    if (matrices.length === 0) return null;

    // Pre-rotate plane from XY into XZ so it lies on vertical wall faces
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(Math.PI / 2);
    const merged = new THREE.BufferGeometry();
    const allPositions: number[] = [];
    const allIndices: number[] = [];

    const basePositions = plane.getAttribute('position');
    const baseIndex = plane.getIndex();
    if (!baseIndex) {
      plane.dispose();
      return null;
    }

    for (let i = 0; i < matrices.length; i++) {
      const offset = i * basePositions.count;
      for (let v = 0; v < basePositions.count; v++) {
        const vec = new THREE.Vector3(
          basePositions.getX(v),
          basePositions.getY(v),
          basePositions.getZ(v)
        );
        vec.applyMatrix4(matrices[i]);
        allPositions.push(vec.x, vec.y, vec.z);
      }
      for (let j = 0; j < baseIndex.count; j++) {
        allIndices.push(baseIndex.array[j] + offset);
      }
    }

    plane.dispose();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(allPositions, 3));
    merged.setIndex(allIndices);
    return merged;
  }, [
    shouldShow,
    innerW,
    innerD,
    wallThickness,
    handles,
    label.enabled,
    wallConfig,
    interiorHeight,
    style,
    slotConfig,
    base,
  ]);

  const material = useGhostMeshMaterial(geometry, { color: GHOST_COLOR, opacity: GHOST_OPACITY });

  if (!geometry || !material) return null;

  const socketZ = baseFloorZ(base, heightUnitMm, lid, cellMask);
  // Use variable vertical position for ghost mesh world-space position
  const holeZ = socketZ + interiorHeight * handles.verticalPosition;

  return <mesh geometry={geometry} material={material} position={[0, 0, holeZ]} renderOrder={2} />;
}
