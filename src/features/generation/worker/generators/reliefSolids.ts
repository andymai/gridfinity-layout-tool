/** A planned relief as a body of the mesh engine, or as solids of the CAD kernel. */

import { polyhedron, setShapeOrigin, unwrap } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { ReliefSolid } from '@/shared/utils/textureRelief';
import { FeatureTag } from './featureTags';

export const fan = (face: readonly number[]): number[] =>
  face.slice(1, -1).flatMap((b, i) => [face[face.length - 1], face[i], b]);

export function reliefManifold(
  module: ManifoldToplevel,
  { points, faces, underside }: ReliefSolid
): Manifold {
  return new module.Manifold(
    new module.Mesh({
      numProp: 3,
      vertProperties: Float32Array.from(points.flat()),
      triVerts: Uint32Array.from([...faces, ...underside].flatMap(fan)),
    })
  );
}

type Point = [number, number, number];

interface Body {
  readonly points: Point[];
  readonly faces: number[][];
}

/** One body for each connected part, because the kernel makes one solid at a time. */
function separateBodies(
  points: ReliefSolid['points'],
  faces: readonly (readonly number[])[]
): readonly Body[] {
  const parent = points.map((_, i) => i);
  const rootOf = (i: number): number => {
    let at = i;
    while (parent[at] !== at) at = parent[at] = parent[parent[at]];
    return at;
  };
  for (const face of faces) for (const i of face) parent[rootOf(i)] = rootOf(face[0]);
  type Growing = Body & { readonly placed: Map<number, number> };
  const bodies = new Map<number, Growing>();
  for (const face of faces) {
    const root = rootOf(face[0]);
    const body: Growing = bodies.get(root) ?? { points: [], faces: [], placed: new Map() };
    bodies.set(root, body);
    const own = face.map((i) => {
      const known = body.placed.get(i);
      if (known !== undefined) return known;
      const [x, y, z] = points[i];
      const made = body.points.push([x, y, z]) - 1;
      body.placed.set(i, made);
      return made;
    });
    // The kernel fans a face from its first corner, and only the last one sees every other.
    body.faces.push([own[own.length - 1], ...own.slice(0, -1)]);
  }
  return [...bodies.values()];
}

/** The caller owns each solid, and gets it through `keep` as soon as it is made. */
export function reliefKernelSolids(
  { points, faces, underside }: ReliefSolid,
  keep: (solid: Shape3D) => void
): readonly ValidSolid[] {
  return separateBodies(points, [...faces, ...underside]).map((body) => {
    const solid = unwrap(polyhedron(body.points, body.faces)) as ValidSolid;
    keep(solid);
    // A face without a tag would take the colour of a neighbour.
    setShapeOrigin(solid, FeatureTag.UNKNOWN);
    return solid;
  });
}
