/** Cuts the texture into the top of a finished lid, for the preview and for each file. */

import { exportSTEP, mesh } from 'brepjs';
import type { Shape3D } from 'brepjs';
import type { BinParams } from '@/shared/types/bin';
import { keepsNaturalOrientation, resolveLidInputs } from '@/shared/utils/lidInputs';
import {
  lidReliefDepths,
  lidReliefHeights,
  lidTopFace,
  planLidRelief,
  resolveLidTexture,
  type LidTopFace,
} from '@/shared/utils/lidTexturePlan';
import type { ReliefSection } from '@/shared/utils/reliefSections';
import { reliefSolid, type ReliefSolid } from '@/shared/utils/reliefSolid';
import type { ReliefObstacle } from '@/shared/utils/textureRelief';
import type { ExportFormat, FaceGroupData, LidMeshData } from '../../bridge/types';
import { lidTextBox } from './lidTextBuilder';
import { taggedArrays, type TaggedArrays } from './manifoldArrays';
import { planeSection } from './planeSection';
import { carveMesh, carveSolid } from './reliefCut';
import { SECTION_BESIDE_MM, SECTION_GAP_MM } from './wallTexture';
import { stlFromMesh } from './utils/taggedStl';
import { unwrapExportBlob } from './utils/exportUnwrap';
import { toIndexedMeshData } from './utils/mesh';

type Point = readonly [number, number, number];

/**
 * Between the frame of a lid and that of its top, where `v` runs to the front
 * and the depth runs down. A lid that lies on its top for the print is turned
 * round X.
 */
function topFrame({ centerX, centerY, topZ }: LidTopFace, turned: boolean) {
  const turn = turned ? -1 : 1;
  return {
    toTop: (x: number, y: number, z: number): Point => [
      x - centerX,
      centerY - turn * y,
      topZ - turn * z,
    ],
    toLid: ([u, v, d]: Point): Point => [centerX + u, turn * (centerY - v), turn * (topZ - d)],
  };
}

function captionObstacles(params: BinParams, face: LidTopFace): readonly ReliefObstacle[] {
  const box = lidTextBox(resolveLidInputs(params));
  if (!box) return [];
  return [
    {
      kind: 'rect',
      x0: box.x0 - face.centerX,
      x1: box.x1 - face.centerX,
      y0: face.centerY - box.y1,
      y1: face.centerY - box.y0,
    },
  ];
}

/** The cutter for the lid that `part` is, or for one piece of it. */
function lidTextureCutters(
  part: Pick<TaggedArrays, 'positions' | 'indices'>,
  params: BinParams,
  turned: boolean
): readonly ReliefSolid[] {
  const texture = resolveLidTexture(params);
  const face = lidTopFace(params);
  if (!texture || !face) return [];
  const { toTop, toLid } = topFrame(face, turned);
  const depths = lidReliefDepths(texture);
  const [top, floor] = depths.solid;
  const [above, highest] = depths.clear;
  const edges = planeSection(part, toTop, [
    top + SECTION_BESIDE_MM,
    floor - SECTION_BESIDE_MM,
    above - SECTION_BESIDE_MM,
    highest,
  ]);
  const sections: ReliefSection[] = [
    { edges: edges[0], solid: true, gapMm: SECTION_GAP_MM },
    { edges: edges[1], solid: true, gapMm: 0 },
    { edges: edges[2], solid: false, gapMm: SECTION_GAP_MM },
    { edges: edges[3], solid: false, gapMm: 0 },
  ];
  const plan = planLidRelief(texture, face, {
    obstacles: captionObstacles(params, face),
    sections,
  });
  if (!plan) return [];
  const relief = reliefSolid([{ plan, heights: lidReliefHeights(texture) }]);
  return [{ ...relief, points: relief.points.map(toLid) }];
}

/** The preview keeps the feature edges that it has. */
export function textureLidPreview(lid: LidMeshData, params: BinParams): LidMeshData {
  const smooth = taggedArrays(lid);
  const carved = carveMesh(smooth, lidTextureCutters(smooth, params, false));
  if (!carved || carved === smooth) return lid;
  const { positions, normals, indices, faceGroups } = carved;
  return {
    ...lid,
    vertices: positions,
    normals,
    indices,
    triangleCount: indices.length / 3,
    ...(faceGroups ? { faceGroups } : {}),
  };
}

export interface LidMesher {
  readonly tolerance: number;
  readonly angularTolerance: number;
}

const meshOf = (solid: Shape3D, mesher: LidMesher): TaggedArrays =>
  taggedArrays(toIndexedMeshData(mesh(solid, mesher)));

/**
 * The exact lid with its texture. `turned` says that it lies on its top. The
 * caller owns the result, and still owns `solid`. It is `solid` itself where
 * the lid has no texture.
 */
export function texturedLidSolid(
  solid: Shape3D,
  params: BinParams,
  turned: boolean,
  mesher: LidMesher
): Shape3D {
  if (!resolveLidTexture(params)) return solid;
  return carveSolid(solid, lidTextureCutters(meshOf(solid, mesher), params, turned));
}

/** A lid or a piece of one as a file, as it lies for the print. The caller still owns `solid`. */
export async function writeTexturedLid(
  solid: Shape3D,
  params: BinParams,
  name: string,
  format: ExportFormat,
  mesher: LidMesher
): Promise<{ readonly data: ArrayBuffer; readonly faceGroups?: readonly FaceGroupData[] }> {
  const turned = !keepsNaturalOrientation(params);
  if (format !== 'step') {
    const smooth = meshOf(solid, mesher);
    const carved = carveMesh(smooth, lidTextureCutters(smooth, params, turned));
    if (carved) return stlFromMesh(carved, name);
  }
  const exact = texturedLidSolid(solid, params, turned, mesher);
  try {
    return format === 'step'
      ? { data: await unwrapExportBlob(exportSTEP(exact), 'STEP').arrayBuffer() }
      : stlFromMesh(meshOf(exact, mesher), name);
  } finally {
    if (exact !== solid) exact.delete();
  }
}
