/**
 * Renders the sliding tray seated on its rail in the 3D preview.
 *
 * The tray is BUILT floor-down at the origin, which is its print orientation.
 * Seating it is this component's job: the resolver reports `restZ` in the bin's
 * own (box) frame, and the world position is that plus the base offset, the
 * same conversion `LidMesh` makes for the lip top. `restX`/`restY` are the
 * cavity offset that an overhang or a pull tab gives the rail.
 *
 * Showing it in place rather than beside the bin is deliberate. The mechanism
 * is the whole point of the feature, and how far the tray stands proud of the
 * rim is a real trap: a rail dropped too little leaves the tray sticking out of
 * the bin, which is only obvious when you can see it sitting there.
 */

import { inPicturesAt } from '@/shared/components/preview/cutView/viewAids';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useShallow } from 'zustand/react/shallow';
import { useDisplayedDesigner } from '@/features/bin-designer/store/displayedDesign';
import { liftOf } from '@/shared/components/preview/modelLook';
import { useModelEdges } from '@/shared/components/preview/useModelEdges';
import { useMeshGeometry } from '@/shared/components/preview/useMeshGeometry';
import { baseFloorZ } from '@/shared/utils/binDimensions';
import { PREVIEW_Z_OFFSET } from '../LidMesh/lidAnchorZ';
import { loosePart } from '../loosePart';

const TRAY = loosePart('tray');

/** Solid enough to read as its own printed part, like the stack plate. */
const BASE_OPACITY = 0.92;

/** Matches LidMesh so companion parts ghost together under xray. */
const XRAY_OPACITY_FACTOR = 0.32;

interface SlideTrayMeshProps {
  color: string;
  /**
   * Distance the lid is lifted by the explode slider. The tray rides it too, so
   * one control opens the whole assembly instead of leaving the tray buried
   * while everything above it lifts away.
   */
  lidOffsetMm: number;
  /** The same in pictures and model files, which still have a lid that is hidden. */
  pictureOffsetMm?: number;
  wireframe?: boolean;
  xray?: boolean;
}

export function SlideTrayMesh({
  color,
  lidOffsetMm,
  pictureOffsetMm = lidOffsetMm,
  wireframe = false,
  xray = false,
}: SlideTrayMeshProps) {
  const { invalidate } = useThree();

  const { slideTrayMesh, floorZ } = useDisplayedDesigner(
    useShallow((s) => ({
      slideTrayMesh: s.generation.mesh?.slideTrayMesh ?? null,
      floorZ: baseFloorZ(s.params.base, s.params.heightUnitMm, s.params.lid, s.params.cellMask),
    }))
  );

  const { geometry, edgesGeometry, hasPrecomputedNormals } = useMeshGeometry({
    vertices: slideTrayMesh?.vertices ?? null,
    normals: slideTrayMesh?.normals ?? null,
    indices: slideTrayMesh?.indices ?? null,
    edgeVertices: slideTrayMesh?.edgeVertices ?? null,
  });

  const edges = useModelEdges(color, xray);
  const matProps = useMemo(
    () => ({
      color,
      emissive: liftOf(color),
      roughness: 0.45,
      metalness: 0,
      wireframe,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: xray ? BASE_OPACITY * XRAY_OPACITY_FACTOR : BASE_OPACITY,
      depthWrite: !xray,
      flatShading: !hasPrecomputedNormals,
    }),
    [color, wireframe, hasPrecomputedNormals, xray]
  );

  useEffect(() => {
    invalidate();
  }, [geometry, lidOffsetMm, invalidate]);

  if (!geometry || !slideTrayMesh) return null;

  const { restX, restY, restZ } = slideTrayMesh;
  const liftedBy = (mm: number): [number, number, number] => [
    restX,
    restY,
    PREVIEW_Z_OFFSET + floorZ + restZ + mm,
  ];
  return (
    <group position={liftedBy(lidOffsetMm)} userData={inPicturesAt(liftedBy(pictureOffsetMm))}>
      <mesh geometry={geometry} userData={TRAY}>
        <meshStandardMaterial {...matProps} />
      </mesh>
      {edgesGeometry && (
        <lineSegments
          visible={!wireframe}
          userData={edges.userData}
          geometry={edgesGeometry}
          renderOrder={1}
        >
          <lineBasicMaterial color={edges.color} depthTest={true} transparent opacity={0.5} />
        </lineSegments>
      )}
    </group>
  );
}
