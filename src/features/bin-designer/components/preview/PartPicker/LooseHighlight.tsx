import { useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Vector3 } from 'three';
import type { BufferGeometry, Matrix4, Object3D } from 'three';
import type { BinPart } from '@/features/bin-designer/utils/partRegions';
import { creaseEdgesOf } from '@/shared/components/preview/creaseEdges';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { shownModel } from '@/shared/components/preview/cutView/shownModel';
import {
  boundOf,
  clippedSurface,
  joinSurfaces,
} from '@/shared/components/preview/parts/clippedSurface';
import { PartTint } from '@/shared/components/preview/parts/PartTint';
import type { ScreenRect } from '@/shared/components/preview/parts/placeBeside';
import { surfaceOutline } from '@/shared/components/preview/parts/surfaceOutline';
import { loosePartOf } from '../loosePart';

interface Placed {
  readonly geometry: BufferGeometry;
  readonly at: Matrix4;
}

function placedParts(model: Object3D | null, parts: readonly BinPart[]): readonly Placed[] {
  if (!model) return [];
  return shownModel(model).solids.flatMap((solid) => {
    const kind = loosePartOf(solid);
    if (!parts.some((part) => part.kind === kind)) return [];
    solid.updateWorldMatrix(true, false);
    return [{ geometry: solid.geometry, at: solid.matrixWorld.clone() }];
  });
}

const isSame = (a: readonly Placed[], b: readonly Placed[]): boolean =>
  a.length === b.length &&
  a.every(({ geometry, at }, i) => geometry === b[i].geometry && at.equals(b[i].at));

const corner = new Vector3();

function movedPoints(points: ArrayLike<number>, at: Matrix4): Float32Array {
  const out = Float32Array.from(points);
  for (let i = 0; i < out.length; i += 3) corner.fromArray(out, i).applyMatrix4(at).toArray(out, i);
  return out;
}

function surfaceOf({ geometry, at }: Placed, cut: CutPlaneEquation | null): Float32Array {
  const { index } = geometry;
  const position = geometry.getAttribute('position');
  const { count } = index ?? position;
  const whole = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    corner
      .fromBufferAttribute(position, index ? index.getX(i) : i)
      .applyMatrix4(at)
      .toArray(whole, i * 3);
  }
  if (!cut) return whole;
  const indices = Uint32Array.from({ length: count }, (_, i) => i);
  return clippedSurface({ vertices: whole, indices }, [[boundOf(cut, 0)]]);
}

interface LooseHighlightProps {
  readonly modelRef: RefObject<Object3D | null>;
  readonly parts: readonly BinPart[];
  readonly color: string;
  readonly selected: boolean;
  readonly strong?: boolean;
  readonly cut: CutPlaneEquation | null;
  readonly onPlace?: (place: ScreenRect) => void;
}

/**
 * Tints parts that are printed apart from the bin. They slide, swing and come in
 * pieces, so each is looked up in the scene rather than placed a second time.
 */
export function LooseHighlight({
  modelRef,
  parts,
  color,
  selected,
  strong,
  cut,
  onPlace,
}: LooseHighlightProps) {
  const { invalidate } = useThree();
  const [placed, setPlaced] = useState<readonly Placed[]>([]);
  useEffect(() => invalidate(), [parts, invalidate]);
  useFrame(() => {
    const now = placedParts(modelRef.current, parts);
    if (!isSame(now, placed)) setPlaced(now);
  });

  const surfaces = useMemo(() => placed.map((part) => surfaceOf(part, cut)), [placed, cut]);
  const surface = useMemo(() => joinSurfaces(surfaces), [surfaces]);
  const outline = useMemo(() => {
    if (!selected) return null;
    return joinSurfaces(
      placed.map(({ geometry, at }, i) => {
        // The edges of the whole part would run on past a cut.
        const edges = cut ? null : creaseEdgesOf(geometry);
        return edges ? movedPoints(edges, at) : surfaceOutline(surfaces[i]);
      })
    );
  }, [placed, surfaces, cut, selected]);

  if (surface.length === 0) return null;
  return <PartTint {...{ surface, outline, color, selected, strong, onPlace }} />;
}
