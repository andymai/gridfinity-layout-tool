import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import {
  buildLayoutProjectFile,
  createProjectPartCollector,
} from '@/shared/generation/buildProjectFile';
import type { ExportFormat, GenerationBridge } from '@/shared/generation/bridge';
import { FORMAT_EXTENSIONS, FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { packageFilesAsZip } from '@/shared/generation/zipExport';
import type { ExportFileFormat } from '@/shared/types/bin';
import { BaseplateBedOverageError } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import type { BaseplateExportPrintSettings } from '@/features/baseplate/utils/buildBaseplateExportPieces';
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

export async function buildFitCheckExport(
  bridge: FitCheckExportBridge,
  input: FitCheckExportInput
): Promise<FitCheckExport> {
  const { layout, format, baseName, printSettings } = input;
  const splitEnabled = input.splitEnabled ?? true;
  const nozzleMm = printSettings.nozzleSizeMm;
  const stored = layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;

  const preview = layoutGenerationInput(layout, stored, nozzleMm);
  const tiling = computeBaseplateTiling(preview.params, preview.bedWidthMm, preview.bedDepthMm);
  if (tiling.bedOverages.length > 0) {
    throw new BaseplateBedOverageError(tiling.bedOverages.map((o) => o.label));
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
  const parts = buildFitCheckParts(full, split ? tiling : undefined);

  const bridgeFormat: ExportFormat = format === 'step' ? 'step' : 'stl';
  const files: { name: string; data: ArrayBuffer }[] = [];
  for (const strip of [parts.width, parts.length]) {
    for (const piece of strip.pieces) {
      const result = await bridge.exportBaseplate(piece.params, bridgeFormat);
      const name = piece.label
        ? `${baseName}_${strip.axis}_${piece.label}`
        : `${baseName}_${strip.axis}`;
      files.push({ name, data: result.data });
    }
  }

  if (format === '3mf') {
    const collector = createProjectPartCollector();
    for (const file of files) collector.addStl(file.name, file.data);
    const project = await buildLayoutProjectFile(collector.parts, {
      name: baseName,
      bedWidthMm: preview.bedWidthMm,
      bedDepthMm: preview.bedDepthMm,
      printSettings: buildThreeMFPrintSettings(printSettings),
    });
    if (project === null) throw new Error('Fit check export produced no geometry');
    return {
      blob: new Blob([project.data], { type: FORMAT_MIME_TYPES['3mf'] }),
      fileName: `${baseName}${FORMAT_EXTENSIONS['3mf']}`,
      pieceCount: files.length,
      split,
    };
  }

  const extension = FORMAT_EXTENSIONS[format];
  return {
    blob: packageFilesAsZip(
      files.map((file) => ({ path: `${file.name}${extension}`, data: file.data }))
    ),
    fileName: `${baseName}.zip`,
    pieceCount: files.length,
    split,
  };
}
