import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, DoubleSide, Vector3 } from 'three';
import type { Camera } from 'three';
import { VIEW_AID } from '@/shared/components/preview/cutView/viewAids';
import type { Bound } from '@/features/bin-designer/utils/partGround';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { partSurface, surfaceOutline } from '@/features/bin-designer/utils/partSurface';
import type { ScreenRect } from '@/features/bin-designer/utils/placeBeside';
import { PREVIEW_Z_OFFSET } from '../LidMesh/lidAnchorZ';
import type { PickableBin } from './usePickableBin';

const HOVER_OPACITY = 0.22;
const SELECTED_OPACITY = 0.4;
/** Over the model and its edge lines, under the labels. */
const ORDER = 2;

function geometryOf(positions: Float32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  return geometry;
}

const corner = new Vector3();

/** The box round a part as the camera sees it. Null for a part with nothing on screen. */
function placeOf(
  surface: BufferGeometry,
  camera: Camera,
  { width, height }: { readonly width: number; readonly height: number }
): ScreenRect | null {
  if (surface.boundingBox === null) surface.computeBoundingBox();
  const box = surface.boundingBox;
  if (!box || box.isEmpty()) return null;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z + PREVIEW_Z_OFFSET).project(camera);
        xs.push(((corner.x + 1) / 2) * width);
        ys.push(((1 - corner.y) / 2) * height);
      }
    }
  }
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

interface PartHighlightProps {
  readonly bin: PickableBin;
  readonly part: BinPart;
  readonly color: string;
  readonly selected: boolean;
  /** Where it shows, each time that the view draws. */
  readonly onPlace?: (place: ScreenRect) => void;
  /** What a cut keeps, in the frame of the mesh. */
  readonly cut: Bound | null;
}

/** Tints one part on its own surface, and outlines it once it is selected. */
export function PartHighlight({ bin, part, color, selected, cut, onPlace }: PartHighlightProps) {
  const { invalidate } = useThree();
  const { surface, outline } = useMemo(() => {
    const positions = partSurface(bin.mesh, part, bin.parts, cut);
    return {
      surface: geometryOf(positions),
      outline: selected ? geometryOf(surfaceOutline(positions)) : null,
    };
  }, [bin, part, cut, selected]);

  useEffect(() => {
    invalidate();
    return () => {
      surface.dispose();
      outline?.dispose();
      invalidate();
    };
  }, [surface, outline, invalidate]);

  useFrame(({ camera, size }) => {
    const place = onPlace && placeOf(surface, camera, size);
    if (place) onPlace(place);
  });

  return (
    <group userData={VIEW_AID}>
      <mesh geometry={surface} renderOrder={ORDER}>
        <meshBasicMaterial
          color={color}
          transparent
          opacity={selected ? SELECTED_OPACITY : HOVER_OPACITY}
          depthWrite={false}
          // Cut triangles do not land on quite the depth of the faces they lie on.
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-4}
          side={DoubleSide}
          toneMapped={false}
        />
      </mesh>
      {outline && (
        <lineSegments geometry={outline} renderOrder={ORDER}>
          <lineBasicMaterial color={color} transparent depthWrite={false} toneMapped={false} />
        </lineSegments>
      )}
    </group>
  );
}
