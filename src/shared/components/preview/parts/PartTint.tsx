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
import { HOVERED_BIT, SELECTED_BIT, WARNED_BIT } from '../cutView/stencilBits';
import { VIEW_AID } from '../cutView/viewAids';
import { useSnowMark } from '../Snow/snowCoverContext';
import type { ScreenRect } from './placeBeside';

const HOVER_OPACITY = 0.22;
const SELECTED_OPACITY = 0.4;
const WARNING_OPACITY = 0.65;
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
  // One layer a pixel, as parts can share a surface and a hidden one can have several.
  stencilWrite: true,
  stencilFunc: NotEqualStencilFunc,
  stencilZPass: ReplaceStencilOp,
} as const;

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
  { width, height }: { readonly width: number; readonly height: number },
  liftMm: number
): ScreenRect | null {
  if (surface.boundingBox === null) surface.computeBoundingBox();
  const box = surface.boundingBox;
  if (!box || box.isEmpty()) return null;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        corner.set(x, y, z + liftMm).project(camera);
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

interface PartTintProps {
  /** Three corners a triangle, nine numbers each. */
  readonly surface: Float32Array;
  /** Pairs of points. A selected part has one. */
  readonly outline?: Float32Array | null;
  readonly color: string;
  readonly selected: boolean;
  /** Also shows where something is in front of it. */
  readonly seeThrough?: boolean;
  /** As strong as a selected part, for one that is lit from outside the view. */
  readonly strong?: boolean;
  /** Marks a problem, which can lie under a selected part or one under the pointer. */
  readonly warns?: boolean;
  /** How far the scene lifts the surface. */
  readonly liftMm?: number;
  /** Where it shows, each time that the view draws. */
  readonly onPlace?: (place: ScreenRect) => void;
}

/** Tints a part of a model on its own surface. */
export function PartTint({
  surface: corners,
  outline: lines = null,
  color,
  selected,
  seeThrough = true,
  strong = selected,
  warns = false,
  liftMm = 0,
  onPlace,
}: PartTintProps) {
  const { invalidate } = useThree();
  const surface = useMemo(() => geometryOf(corners), [corners]);
  const outline = useMemo(() => lines && geometryOf(lines), [lines]);

  useSnowMark({ surface: corners, liftMm, color, melts: selected || warns });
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
    const place = onPlace && placeOf(surface, camera, size, liftMm);
    if (place) onPlace(place);
  });

  const [bit, opacity] = warns
    ? [WARNED_BIT, WARNING_OPACITY]
    : [selected ? SELECTED_BIT : HOVERED_BIT, strong ? SELECTED_OPACITY : HOVER_OPACITY];
  const tint = {
    ...TINT,
    ...{ color, stencilRef: bit, stencilWriteMask: bit, stencilFuncMask: bit },
  };
  return (
    <group userData={VIEW_AID}>
      <mesh geometry={surface} renderOrder={ORDER}>
        <meshBasicMaterial {...tint} opacity={opacity} />
      </mesh>
      {seeThrough && (
        <mesh geometry={surface} renderOrder={ORDER + 0.1}>
          <meshBasicMaterial {...tint} depthFunc={GreaterDepth} opacity={opacity * HIDDEN_SHARE} />
        </mesh>
      )}
      {outline && (
        <lineSegments geometry={outline} renderOrder={ORDER}>
          <lineBasicMaterial color={color} transparent depthWrite={false} toneMapped={false} />
        </lineSegments>
      )}
      {outline && seeThrough && (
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
