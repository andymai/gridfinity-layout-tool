import { IN_PICTURES } from '@/shared/components/preview/cutView/viewAids';
import { glowOf } from '@/shared/components/preview/modelLook';
import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { useShallow } from 'zustand/react/shallow';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { MarginMeshEntry } from '../../store/baseplatePageStore';
import { MESH_MATERIAL_PROPS } from './materialProps';
import { PlateEdges } from './PlateEdges';
import { useMeshGeometry } from './useMeshGeometry';
import { railPosition } from './railPosition';
import type { StackFieldSize } from './railPosition';

/** Face opacity in xray mode (matches the body/split meshes). */
const XRAY_OPACITY = 0.3;

function MarginRailMesh({
  entry,
  color,
  exploded,
  xray,
  wireframe,
  stackField,
}: {
  entry: MarginMeshEntry;
  color: string;
  exploded: boolean;
  xray: boolean;
  wireframe: boolean;
  stackField?: StackFieldSize | null;
}) {
  const { invalidate } = useThree();
  const { geometry, edgesGeometry, hasPrecomputedNormals } = useMeshGeometry({
    vertices: entry.mesh.vertices,
    normals: entry.mesh.normals,
    indices: entry.mesh.indices,
    edgeVertices: entry.mesh.edgeVertices,
  });

  useEffect(() => {
    if (geometry) invalidate();
  }, [geometry, invalidate]);

  if (!geometry) return null;

  const { x, y } = railPosition(entry, exploded, stackField);

  return (
    <group position={[x, y, 0.1]}>
      <mesh geometry={geometry}>
        <meshStandardMaterial
          {...MESH_MATERIAL_PROPS}
          color={color}
          emissive={glowOf(color, MESH_MATERIAL_PROPS.emissiveIntensity)}
          flatShading={!hasPrecomputedNormals}
          wireframe={wireframe}
          transparent={xray}
          opacity={xray ? XRAY_OPACITY : 1}
          depthWrite={!xray}
        />
      </mesh>
      {edgesGeometry && (
        <PlateEdges
          visible={!wireframe}
          userData={IN_PICTURES}
          geometry={edgesGeometry}
          modelColor={color}
          xray={xray}
        />
      )}
    </group>
  );
}

/**
 * Renders detached margin rails. Each rail mesh is centered at the
 * origin and placed by its `worldOffsetMm`; rails render in every mode (split,
 * unsplit, or stacked) whenever `detachMargins` produced them. In stack-print
 * mode pass `stackField` so rails ring the tower field instead of the absent
 * assembled body.
 */
export function MarginMeshes({
  color,
  xray = false,
  wireframe = false,
  stackField,
}: {
  color: string;
  xray?: boolean;
  wireframe?: boolean;
  stackField?: StackFieldSize | null;
}) {
  const { marginMeshes, splitViewMode } = useBaseplatePageStore(
    useShallow((s) => ({ marginMeshes: s.marginMeshes, splitViewMode: s.splitViewMode }))
  );
  if (marginMeshes.length === 0) return null;

  const exploded = splitViewMode === 'exploded';

  return (
    <>
      {marginMeshes.map((entry) => (
        <MarginRailMesh
          key={entry.id}
          entry={entry}
          color={color}
          exploded={exploded}
          xray={xray}
          wireframe={wireframe}
          stackField={stackField}
        />
      ))}
    </>
  );
}
