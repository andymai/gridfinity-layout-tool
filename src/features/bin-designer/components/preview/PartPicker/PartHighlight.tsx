import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, DoubleSide } from 'three';
import { VIEW_AID } from '@/shared/components/preview/cutView/viewAids';
import type { Bound } from '@/features/bin-designer/utils/partGround';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { partSurface, surfaceOutline } from '@/features/bin-designer/utils/partSurface';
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

interface PartHighlightProps {
  readonly bin: PickableBin;
  readonly part: BinPart;
  readonly color: string;
  readonly selected: boolean;
  /** What a cut keeps, in the frame of the mesh. */
  readonly cut: Bound | null;
}

/** Tints one part on its own surface, and outlines it once it is selected. */
export function PartHighlight({ bin, part, color, selected, cut }: PartHighlightProps) {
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
