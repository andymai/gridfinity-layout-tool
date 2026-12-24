import type { CombinedExportResult, GenerationBridge } from '@/shared/generation/bridge';
import type { ThreeMFPrintSettings } from '@/shared/generation/export';
import { dedupeFileNames } from '@/shared/generation/dedupeFileNames';
import { labelPlateExportOptions } from '@/shared/generation/labelPlateExportOptions';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { packageFilesAsZip } from '@/shared/generation/zipExport';
import type { ZipBinaryFile } from '@/shared/generation/zipExport';
import type { PrintSettings } from '@/shared/printSettings';
import { withLabelListLine } from '@/shared/utils/labelList';
import { designLabelPlates } from '@/shared/utils/labelSocketPlan';
import type { BinParams, ExportFileFormat } from '@/features/bin-designer/types';
import { buildBinDownloadPayload } from '@/features/bin-designer/utils/binDownloadHelpers';
import { sanitizeFileName } from '@/features/bin-designer/utils/fileNaming';
import { buildLabelPlates3MF } from '@/features/bin-designer/utils/labelPlateColors';

export type LabelListExportBridge = Pick<GenerationBridge, 'exportCombined' | 'exportLabelPlates'>;

export interface LabelListExportRequest {
  readonly params: BinParams;
  readonly format: ExportFileFormat;
  readonly baseName: string;
  readonly bridge: LabelListExportBridge;
  readonly printSettings: PrintSettings;
  readonly threeMFPrintSettings: ThreeMFPrintSettings;
  readonly bedFit?: { printBed: { widthMm: number; depthMm: number }; nozzleSizeMm: number };
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: { current: number; total: number }) => void;
}

export interface LabelListLine {
  readonly index: number;
  readonly name: string;
}

export type LabelListExportResult =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'nothing'; readonly failedLines: readonly LabelListLine[] }
  | {
      readonly kind: 'zip';
      readonly zip: Blob;
      readonly fileName: string;
      readonly failedLines: readonly LabelListLine[];
      readonly unfitLines: readonly LabelListLine[];
    };

const FILE_TEXT_MAX = 80;

export function hasLabelList(params: BinParams): boolean {
  return (params.labelList?.length ?? 0) > 0;
}

function usesPlates(params: BinParams): boolean {
  return params.label.enabled && (params.label.mode ?? 'text') === 'socket';
}

function lineName(line: readonly string[]): string {
  return line
    .map((text) => text.trim())
    .filter((text) => text !== '')
    .join(', ');
}

function lineFileText(line: readonly string[], index: number): string {
  const text = sanitizeFileName(
    line
      .map((part) => part.trim())
      .filter((part) => part !== '')
      .join('-')
  )
    .slice(0, FILE_TEXT_MAX)
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return text === '' ? `line-${index + 1}` : text;
}

function extensionOf(format: ExportFileFormat): string {
  return format === 'step' ? '.step' : format === '3mf' ? '.3mf' : '.stl';
}

async function binFiles(
  result: CombinedExportResult,
  request: LabelListExportRequest,
  params: BinParams,
  path: string
): Promise<ZipBinaryFile[]> {
  const { format } = request;
  if (format === 'stl') {
    const base = path.replace(/\.stl$/, '');
    return result.pieces.map((piece) => ({
      path: piece.label === 'bin' ? path : `${base}_${piece.label}.stl`,
      data: piece.data,
    }));
  }
  const { blob } = buildBinDownloadPayload(
    format,
    result,
    params,
    path,
    format === '3mf'
      ? {
          modelName: path.replace(/\.[^.]+$/, ''),
          threeMFPrintSettings: request.threeMFPrintSettings,
        }
      : null
  );
  return [{ path, data: await blob.arrayBuffer() }];
}

function manifestText(
  lines: readonly { line: LabelListLine; path: string }[],
  failed: readonly LabelListLine[],
  unfit: readonly LabelListLine[]
): string {
  const label = (line: LabelListLine): string =>
    `Line ${line.index + 1}${line.name ? `: ${line.name}` : ''}`;
  const out = ['Label list export', '', ...lines.map((l) => `${label(l.line)} -> ${l.path}`)];
  if (unfit.length > 0) {
    out.push('', 'A label of these lines does not fit and prints blank:', ...unfit.map(label));
  }
  if (failed.length > 0) {
    out.push('', 'These lines failed to export:', ...failed.map(label));
  }
  return `${out.join('\n')}\n`;
}

export async function exportLabelList(
  request: LabelListExportRequest
): Promise<LabelListExportResult> {
  const { params, format, baseName, bridge, printSettings, signal, onProgress } = request;
  const lines = params.labelList ?? [];
  const nozzle = printSettings.nozzleSizeMm;
  const workerFormat = format === 'step' ? 'step' : 'stl';
  const plates = usesPlates(params);
  const ext = extensionOf(format);

  const paths = dedupeFileNames(
    lines.map((line, i) =>
      plates
        ? `labels/${lineFileText(line, i)}${ext}`
        : `${baseName}_${lineFileText(line, i)}${ext}`
    )
  );

  const files: ZipBinaryFile[] = [];
  const shipped: { line: LabelListLine; path: string }[] = [];
  const failedLines: LabelListLine[] = [];
  const unfitLines: LabelListLine[] = [];

  if (plates) {
    const { labelList: _list, ...design } = params;
    const result = await bridge.exportCombined(
      withSocketNozzle(design, nozzle),
      workerFormat,
      request.bedFit ? { bedFit: request.bedFit } : undefined
    );
    files.push(...(await binFiles(result, request, design, `${baseName}${ext}`)));
  }

  onProgress?.({ current: 0, total: lines.length });
  for (let i = 0; i < lines.length; i++) {
    if (signal?.aborted) return { kind: 'cancelled' };
    const line: LabelListLine = { index: i, name: lineName(lines[i]) };
    const lineParams = withLabelListLine(params, i, nozzle);
    try {
      if (plates) {
        const specs = designLabelPlates(lineParams, nozzle).map((p) => ({
          widthU: p.widthU,
          text: p.text,
          ...(p.icon ? { icon: p.icon } : {}),
        }));
        if (specs.length === 0) throw new Error('No label plates');
        const result = await bridge.exportLabelPlates(
          specs,
          labelPlateExportOptions(lineParams.textDefaults, printSettings.layerHeightMm),
          workerFormat
        );
        const data =
          format === '3mf'
            ? await buildLabelPlates3MF(
                result,
                lineParams.featureColors,
                paths[i].replace(/^labels\/|\.3mf$/g, ''),
                buildThreeMFPrintSettings(printSettings)
              ).arrayBuffer()
            : result.data;
        files.push({ path: paths[i], data });
        if ((result.textOverflowCount ?? 0) > 0) unfitLines.push(line);
      } else {
        const result = await bridge.exportCombined(
          withSocketNozzle(lineParams, nozzle),
          workerFormat,
          request.bedFit ? { bedFit: request.bedFit } : undefined
        );
        files.push(...(await binFiles(result, request, lineParams, paths[i])));
        if ((result.labelTextOverflow?.length ?? 0) > 0) unfitLines.push(line);
      }
      shipped.push({ line, path: paths[i] });
    } catch {
      failedLines.push(line);
    }
    onProgress?.({ current: i + 1, total: lines.length });
  }
  if (signal?.aborted) return { kind: 'cancelled' };

  if (shipped.length === 0) return { kind: 'nothing', failedLines };
  return {
    kind: 'zip',
    zip: packageFilesAsZip(files, [
      { name: 'manifest.txt', content: manifestText(shipped, failedLines, unfitLines) },
    ]),
    fileName: `${baseName}_labels.zip`,
    failedLines,
    unfitLines,
  };
}
