import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  GreaterDepth,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  Vector3,
} from 'three';
import type { Camera } from 'three';
import { HOVERED_BIT, SELECTED_BIT } from '@/shared/components/preview/cutView/stencilBits';
import { VIEW_AID } from '@/shared/components/preview/cutView/viewAids';
import type { Bound } from '@/features/bin-designer/utils/partGround';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import {
  partSurface,
  surfaceOutline,
  wholeSurface,
} from '@/features/bin-designer/utils/partSurface';
import type { ScreenRect } from '@/features/bin-designer/utils/placeBeside';
import { partUnderPlate, seatedMesh } from '../LabelPlateMeshes/seatedPlate';
import { PREVIEW_Z_OFFSET } from '../LidMesh/lidAnchorZ';
import type { PickableBin } from './usePickableBin';

const HOVER_OPACITY = 0.22;
const SELECTED_OPACITY = 0.4;
/** Of what is behind something else. The list can choose a part that is out of sight. */
const HIDDEN_SHARE = 0.4;
/** Over the model and its edge lines, under the labels. */
const ORDER = 2;
const TINT = {
  transparent: true,
  depthWrite: false,
  // Cut triangles do not land on quite the depth of the faces they lie on.
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -4,
  side: DoubleSide,
  toneMapped: false,
  stencilWrite: true,
  stencilZPass: ReplaceStencilOp,
} as const;
const HIDDEN = {
  depthFunc: GreaterDepth,
  stencilFunc: NotEqualStencilFunc,
} as const;

function geometryOf(positions: Float32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  return geometry;
}

function joined(surfaces: readonly Float32Array[]): Float32Array {
  const all = new Float32Array(surfaces.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const surface of surfaces) {
    all.set(surface, at);
    at += surface.length;
  }
  return all;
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
  /** How far the label plates are out of their sockets. */
  readonly plateSlideMm?: number;
}

/** Tints one part on its own surface, and outlines it once it is selected. */
export function PartHighlight({
  bin,
  part,
  color,
  selected,
  cut,
  onPlace,
  plateSlideMm = 0,
}: PartHighlightProps) {
  const { invalidate } = useThree();
  const own = useMemo(() => partSurface(bin.mesh, part, bin.parts, cut), [bin, part, cut]);
  // A plate hides the socket that it sits in.
  const plates = useMemo(
    () => bin.plates.filter((plate) => partUnderPlate(plate, bin.parts)?.key === part.key),
    [bin, part]
  );
  const slideMm = plates.length > 0 ? plateSlideMm : 0;
  const surface = useMemo(() => {
    const seated = plates.map((plate) => wholeSurface(seatedMesh(plate, slideMm), cut));
    return geometryOf(seated.length > 0 ? joined([own, ...seated]) : own);
  }, [own, plates, slideMm, cut]);
  const outline = useMemo(
    () => (selected ? geometryOf(surfaceOutline(own)) : null),
    [own, selected]
  );

  useEffect(() => {
    invalidate();
    return () => {
      surface.dispose();
      invalidate();
    };
  }, [surface, invalidate]);
  useEffect(() => {
    invalidate();
    return () => outline?.dispose();
  }, [outline, invalidate]);

  useFrame(({ camera, size }) => {
    const place = onPlace && placeOf(surface, camera, size);
    if (place) onPlace(place);
  });

  const opacity = selected ? SELECTED_OPACITY : HOVER_OPACITY;
  const bit = selected ? SELECTED_BIT : HOVERED_BIT;
  const tint = {
    ...TINT,
    ...{ color, stencilRef: bit, stencilWriteMask: bit, stencilFuncMask: bit },
  };
  return (
    <group userData={VIEW_AID}>
      <mesh geometry={surface} renderOrder={ORDER}>
        <meshBasicMaterial {...tint} opacity={opacity} />
      </mesh>
      <mesh geometry={surface} renderOrder={ORDER + 0.1}>
        <meshBasicMaterial {...tint} {...HIDDEN} opacity={opacity * HIDDEN_SHARE} />
      </mesh>
      {outline && (
        <lineSegments geometry={outline} renderOrder={ORDER}>
          <lineBasicMaterial color={color} transparent depthWrite={false} toneMapped={false} />
        </lineSegments>
      )}
      {outline && (
        <lineSegments geometry={outline} renderOrder={ORDER + 0.1}>
          <lineBasicMaterial
            color={color}
            transparent
            opacity={HIDDEN_SHARE}
            depthFunc={GreaterDepth}
            depthWrite={false}
            toneMapped={false}
          />
        </lineSegments>
      )}
    </group>
  );
}
