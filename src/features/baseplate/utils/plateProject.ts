import { getUserMessage, isErr } from '@/core/result';
import { buildLayoutProjectFile, footprintOf } from '@/shared/generation/buildProjectFile';
import type { ProjectFileResult } from '@/shared/generation/buildProjectFile';
import type { ThreeMFObject } from '@/shared/generation/export';
import { DEFAULT_PLATE_MARGIN_MM } from '@/shared/generation/platePacking';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import type { SlicerSettings } from '@/shared/generation/stlTo3mf';

export interface PlateProjectPart {
  readonly name: string;
  readonly stl: ArrayBuffer;
  readonly copies: number;
}

export interface PlateProjectRequest {
  readonly name: string;
  readonly parts: readonly PlateProjectPart[];
  readonly bedWidthMm: number;
  readonly bedDepthMm: number;
  readonly printSettings: SlicerSettings;
}

/** `buildLayoutProjectFile` leaves out a part without geometry, and a plate with a gap is no use. */
function objectsOf({ name, stl, copies }: PlateProjectPart): ThreeMFObject[] {
  const mesh = parseSTLBinary(stl);
  if (isErr(mesh)) throw new Error(getUserMessage(mesh.error));
  if (mesh.value.vertices.length === 0) throw new Error(`Part ${name} has no geometry`);
  return Array.from({ length: copies }, () => ({ name, ...mesh.value }));
}

export async function buildPlateProject(request: PlateProjectRequest): Promise<ProjectFileResult> {
  const { name, parts, bedWidthMm, bedDepthMm, printSettings } = request;
  const objects = parts.flatMap(objectsOf);
  // The split fills the bed to its edges, so the usual margin would call a piece that fits too large.
  const room = objects.map(({ vertices }) => {
    const { widthMm, depthMm } = footprintOf(vertices);
    return Math.min(bedWidthMm - widthMm, bedDepthMm - depthMm) / 2;
  });
  const project = await buildLayoutProjectFile(objects, {
    name,
    bedWidthMm,
    bedDepthMm,
    printSettings: buildThreeMFPrintSettings(printSettings),
    marginMm: Math.max(0, Math.min(DEFAULT_PLATE_MARGIN_MM, ...room)),
    quarterTurns: true,
  });
  if (project === null) throw new Error('This baseplate has no parts');
  return project;
}
