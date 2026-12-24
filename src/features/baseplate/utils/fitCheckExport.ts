import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { err, ok } from '@/core/result';
import type { Result } from '@/core/result';
import {
  buildLayoutProjectFile,
  createProjectPartCollector,
} from '@/shared/generation/buildProjectFile';
import type { ExportFormat, GenerationBridge } from '@/shared/generation/bridge';
import { FORMAT_EXTENSIONS, FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { packageFilesAsZip } from '@/shared/generation/zipExport';
import type { ExportFileFormat, ResolvedBaseplateParams } from '@/shared/types/bin';
import type { BaseplateExportPrintSettings } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import type { PieceBedOverage } from '@/features/baseplate/types/tiling';
import { buildFitCheckParts } from '@/features/baseplate/utils/fitCheck';
import { layoutGenerationInput } from '@/features/baseplate/utils/layoutGenerationInput';
import type { PlateLayout } from '@/features/baseplate/utils/layoutGenerationInput';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';

export type FitCheckExportBridge = Pick<GenerationBridge, 'exportBaseplate'>;

export interface FitCheckExportInput {
  readonly layout: PlateLayout;
  readonly format: ExportFileFormat;
  readonly baseName: string;
  readonly printSettings: BaseplateExportPrintSettings;
  readonly splitEnabled?: boolean;
}

export interface FitCheckExport {
  readonly blob: Blob;
  readonly fileName: string;
  readonly pieceCount: number;
  readonly split: boolean;
}

export type FitCheckExportError =
  | { readonly kind: 'bedOverage'; readonly overages: readonly PieceBedOverage[] }
  | { readonly kind: 'noGeometry' }
  | { readonly kind: 'generationFailed'; readonly cause: unknown };

function pieceLengthMm(params: ResolvedBaseplateParams): number {
  const widthMm = params.width * params.gridUnitMm + params.paddingLeft + params.paddingRight;
  const depthMm =
    params.depth * (params.gridUnitMmY ?? params.gridUnitMm) +
    params.paddingFront +
    params.paddingBack;
  return Math.round(Math.max(widthMm, depthMm) * 100) / 100;
}

export function fitCheckExtension(format: ExportFileFormat): string {
  return format === '3mf' ? FORMAT_EXTENSIONS['3mf'] : '.zip';
}

export async function buildFitCheckExport(
  bridge: FitCheckExportBridge,
  input: FitCheckExportInput
): Promise<Result<FitCheckExport, FitCheckExportError>> {
  const { layout, format, baseName, printSettings } = input;
  const splitEnabled = input.splitEnabled ?? true;
  const nozzleMm = printSettings.nozzleSizeMm;
  const stored = layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;

  const preview = layoutGenerationInput(layout, stored, nozzleMm);
  const tiling = computeBaseplateTiling(preview.params, preview.bedWidthMm, preview.bedDepthMm);
  if (tiling.bedOverages.length > 0) {
    return err({ kind: 'bedOverage', overages: tiling.bedOverages });
  }

  const { params: full } = layoutGenerationInput(
    layout,
    { ...stored, stackPrint: undefined, detachMargins: false },
    nozzleMm,
    null,
    null,
    splitEnabled
  );
  const split = splitEnabled && tiling.isSplit;
  const parts = buildFitCheckParts(full, split ? tiling : undefined, {
    widthMm: preview.bedWidthMm,
    depthMm: preview.bedDepthMm,
  });

  const bridgeFormat: ExportFormat = format === 'step' ? 'step' : 'stl';
  const files: { name: string; data: ArrayBuffer; lengthMm: number }[] = [];
  try {
    for (const strip of [parts.width, parts.length]) {
      for (const piece of strip.pieces) {
        const result = await bridge.exportBaseplate(piece.params, bridgeFormat);
        const name = `${baseName}_${strip.axis}_${piece.mark}`;
        files.push({ name, data: result.data, lengthMm: pieceLengthMm(piece.params) });
      }
    }
  } catch (cause: unknown) {
    return err({ kind: 'generationFailed', cause });
  }

  const fileName = `${baseName}${fitCheckExtension(format)}`;
  if (format === '3mf') {
    const collector = createProjectPartCollector();
    const longestFirst = [...files].sort((a, b) => b.lengthMm - a.lengthMm);
    for (const file of longestFirst) collector.addStl(file.name, file.data);
    const project = await buildLayoutProjectFile(collector.parts, {
      name: baseName,
      bedWidthMm: preview.bedWidthMm,
      bedDepthMm: preview.bedDepthMm,
      printSettings: buildThreeMFPrintSettings(printSettings),
      keepOrder: true,
      quarterTurns: true,
      marginMm: 0,
    });
    if (project === null) return err({ kind: 'noGeometry' });
    return ok({
      blob: new Blob([project.data], { type: FORMAT_MIME_TYPES['3mf'] }),
      fileName,
      pieceCount: files.length,
      split,
    });
  }

  const extension = FORMAT_EXTENSIONS[format];
  return ok({
    blob: packageFilesAsZip(
      files.map((file) => ({ path: `${file.name}${extension}`, data: file.data }))
    ),
    fileName,
    pieceCount: files.length,
    split,
  });
}
