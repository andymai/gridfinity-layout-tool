/** Cuts planned reliefs out of a finished part, with the mesh engine or with the CAD kernel. */

import { cutAll, unwrap } from 'brepjs';
import type { Shape3D, ValidSolid } from 'brepjs';
import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import type { ReliefSolid } from '@/shared/utils/reliefSolid';
import { getLoadedManifoldModule } from '../manifoldRuntime';
import {
  arraysFromManifold,
  manifoldFromArrays,
  type TaggedArrays,
  type TaggedManifold,
} from './manifoldArrays';
import { reliefKernelSolids, reliefManifold } from './reliefSolids';

/** The caller still owns `body`, and gets each solid that this makes through `keep`. */
export function carveManifold(
  module: ManifoldToplevel,
  { idToTag }: Pick<TaggedManifold, 'idToTag'>,
  body: Manifold,
  cutters: readonly ReliefSolid[],
  keep: (made: Manifold) => void
): TaggedArrays {
  const tools = cutters.map((cutter) => {
    const tool = reliefManifold(module, cutter);
    keep(tool);
    return tool;
  });
  const cut = module.Manifold.difference([body, ...tools]);
  keep(cut);
  return arraysFromManifold(cut, idToTag && ((id) => idToTag.get(id)));
}

/** Null where the mesh engine is missing or refuses the mesh. */
export function carveMesh(
  mesh: TaggedArrays,
  cutters: readonly ReliefSolid[]
): TaggedArrays | null {
  if (cutters.length === 0) return mesh;
  const module = getLoadedManifoldModule();
  const { positions, indices, faceGroups } = mesh;
  const part = module && manifoldFromArrays(module, positions, indices, faceGroups);
  if (!module || !part) return null;
  const made = [part.manifold];
  try {
    return carveManifold(module, part, part.manifold, cutters, (m) => made.push(m));
  } finally {
    for (const m of made) m.delete();
  }
}

/** The caller owns the result, and still owns `solid`. It is `solid` itself without cutters. */
export function carveSolid(solid: Shape3D, cutters: readonly ReliefSolid[]): Shape3D {
  if (cutters.length === 0) return solid;
  const tools: ValidSolid[] = [];
  try {
    for (const cutter of cutters) {
      reliefKernelSolids(cutter, (tool) => tools.push(tool as ValidSolid));
    }
    return unwrap(cutAll(solid as ValidSolid, tools));
  } finally {
    for (const tool of tools) tool.delete();
  }
}
