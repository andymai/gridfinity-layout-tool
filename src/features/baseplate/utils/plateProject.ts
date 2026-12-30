import { err, isErr, ok, validationImportFailed } from '@/core/result';
import type { Result, ValidationError } from '@/core/result';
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
function objectsOf({
  name,
  stl,
  copies,
}: PlateProjectPart): Result<ThreeMFObject[], ValidationError> {
  const mesh = parseSTLBinary(stl);
  if (isErr(mesh)) return mesh;
  if (mesh.value.vertices.length === 0) {
    return err(validationImportFailed([`Part ${name} has no geometry`]));
  }
  return ok(Array.from({ length: copies }, () => ({ name, ...mesh.value })));
}

export async function buildPlateProject(
  request: PlateProjectRequest
): Promise<Result<ProjectFileResult, ValidationError>> {
  const { name, parts, bedWidthMm, bedDepthMm, printSettings } = request;
  const objects: ThreeMFObject[] = [];
  for (const part of parts) {
    const copies = objectsOf(part);
    if (isErr(copies)) return copies;
    objects.push(...copies.value);
  }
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
  return project === null
    ? err(validationImportFailed(['The baseplate has no parts']))
    : ok(project);
}
