import { isErr } from '@/core/result';
import type { CombinedExportResult, GenerationBridge } from '@/shared/generation/bridge';
import type { ThreeMFPrintSettings } from '@/shared/generation/export';
import { BIN_PIECE_LABEL } from '@/shared/generation/exportUtils';
import { hasMeshFault } from '@/shared/generation/meshFault';
import { labelPlateExportOptions } from '@/shared/generation/labelPlateExportOptions';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { packageFilesAsZip } from '@/shared/generation/zipExport';
import type { ZipBinaryFile } from '@/shared/generation/zipExport';
import type { PrintSettings } from '@/shared/printSettings';
import { withLabelListLine } from '@/shared/utils/labelList';
import { designLabelPlates } from '@/shared/utils/labelSocketPlan';
import type { BinParams, ExportFileFormat } from '@/features/bin-designer/types';
import {
  buildBinDownloadPayload,
  buildSplit3MFPieces,
} from '@/features/bin-designer/utils/binDownloadHelpers';
import type { SplitExportOptions } from '@/features/bin-designer/utils/binDownloadHelpers';
import { exportSplitParts } from '@/features/bin-designer/utils/binParts';
import type { BinSplit } from '@/features/bin-designer/utils/binSplitPlan';
import { sanitizeFileName } from '@/features/bin-designer/utils/fileNaming';
import { buildLabelPlates3MF } from '@/features/bin-designer/utils/labelPlateColors';

export type LabelListExportBridge = Pick<
  GenerationBridge,
  'exportCombined' | 'exportLabelPlates' | 'exportSplitBin'
>;

export interface LabelListExportRequest {
  readonly params: BinParams;
  readonly format: ExportFileFormat;
  readonly baseName: string;
  readonly bridge: LabelListExportBridge;
  readonly printSettings: PrintSettings;
  readonly threeMFPrintSettings: ThreeMFPrintSettings;
  readonly bedFit?: { printBed: { widthMm: number; depthMm: number }; nozzleSizeMm: number };
  readonly split?: Omit<BinSplit, 'totalPieceCount'>;
  readonly splitOptions?: SplitExportOptions;
  /** Ends the export at the first bin whose mesh has a fault. */
  readonly stopAtFault?: boolean;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: { current: number; total: number }) => void;
}

export interface LabelListLine {
  readonly index: number;
  readonly name: string;
}

interface FailedLines {
  readonly failedLines: readonly LabelListLine[];
  /** One for each of `failedLines`, in the same order. */
  readonly errors: readonly unknown[];
}

export type LabelListExportResult =
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'fault' }
  | ({ readonly kind: 'nothing' } & FailedLines)
  | ({
      readonly kind: 'zip';
      readonly zip: Blob;
      readonly fileName: string;
      readonly unfitLines: readonly LabelListLine[];
    } & FailedLines);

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

function withSuffix(path: string, n: number): string {
  if (n === 1) return path;
  const dot = path.lastIndexOf('.');
  return `${path.slice(0, dot)}-${n}${path.slice(dot)}`;
}

function piecePaths(
  result: CombinedExportResult,
  format: ExportFileFormat,
  path: string
): string[] {
  if (format !== 'stl') return [path];
  const base = path.replace(/\.stl$/, '');
  return result.pieces.map((piece) =>
    piece.label === BIN_PIECE_LABEL ? path : `${base}_${piece.label}.stl`
  );
}

function claimPath(
  used: Set<string>,
  candidate: string,
  pathsFor: (path: string) => readonly string[]
): string {
  for (let n = 1; ; n++) {
    const path = withSuffix(candidate, n);
    const keys = pathsFor(path).map((p) => p.toLowerCase());
    if (keys.every((key) => !used.has(key))) {
      for (const key of keys) used.add(key);
      return path;
    }
  }
}

async function binFiles(
  result: CombinedExportResult,
  request: LabelListExportRequest,
  params: BinParams,
  path: string
): Promise<ZipBinaryFile[]> {
  const { format } = request;
  if (format === 'stl') {
    const paths = piecePaths(result, format, path);
    return result.pieces.map((piece, i) => ({ path: paths[i], data: piece.data }));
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

interface ExportedBin {
  readonly path: string;
  readonly files: readonly ZipBinaryFile[];
  readonly overflow: boolean;
  readonly fault: boolean;
}

function stopsAt(
  { stopAtFault, signal, format }: LabelListExportRequest,
  pieces: readonly { readonly data: ArrayBuffer }[]
): boolean {
  return (
    stopAtFault === true &&
    signal?.aborted !== true &&
    format !== 'step' &&
    pieces.some(({ data }) => hasMeshFault(data))
  );
}

async function exportBin(
  request: LabelListExportRequest,
  params: BinParams,
  candidate: string,
  used: Set<string>
): Promise<ExportedBin> {
  const { bridge, format, split } = request;
  const nozzle = request.printSettings.nozzleSizeMm;
  const workerFormat = format === 'step' ? 'step' : 'stl';
  if (!split) {
    const result = await bridge.exportCombined(
      withSocketNozzle(params, nozzle),
      workerFormat,
      request.bedFit ? { bedFit: request.bedFit } : undefined
    );
    const path = claimPath(used, candidate, (p) => piecePaths(result, format, p));
    return {
      path,
      files: await binFiles(result, request, params, path),
      overflow: (result.labelTextOverflow?.length ?? 0) > 0,
      fault: stopsAt(request, result.pieces),
    };
  }

  const parts = await exportSplitParts(
    bridge,
    withSocketNozzle(params, nozzle),
    split,
    nozzle,
    workerFormat
  );
  const ext = extensionOf(format);
  const stem = claimPath(used, candidate, (p) => [p, `${p.slice(0, -ext.length)}/`]).slice(
    0,
    -ext.length
  );
  const pieces =
    format === '3mf'
      ? await buildSplit3MFPieces(
          parts,
          params,
          stem,
          request.threeMFPrintSettings,
          request.splitOptions
        )
      : [...parts.binPieces, ...parts.companionPieces];
  return {
    path: `${stem}/`,
    files: pieces.map(({ data, label }) => ({ path: `${stem}/${stem}_${label}${ext}`, data })),
    overflow: (parts.labelTextOverflow?.length ?? 0) > 0,
    fault: stopsAt(request, [...parts.binPieces, ...parts.companionPieces]),
  };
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

  const used = new Set<string>(['manifest.txt']);
  const files: ZipBinaryFile[] = [];
  const shipped: { line: LabelListLine; path: string }[] = [];
  const failedLines: LabelListLine[] = [];
  const errors: unknown[] = [];
  const unfitLines: LabelListLine[] = [];

  if (plates) {
    const { labelList: _list, ...design } = params;
    const bin = await exportBin(request, design, `${baseName}${ext}`, used);
    if (bin.fault) return { kind: 'fault' };
    files.push(...bin.files);
  }

  onProgress?.({ current: 0, total: lines.length });
  for (let i = 0; i < lines.length; i++) {
    if (signal?.aborted) return { kind: 'cancelled' };
    const line: LabelListLine = { index: i, name: lineName(lines[i]) };
    const lineParams = withLabelListLine(params, i, nozzle);
    const candidate = plates
      ? `labels/${lineFileText(lines[i], i)}${ext}`
      : `${baseName}_${lineFileText(lines[i], i)}${ext}`;
    try {
      let path: string;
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
        if (stopsAt(request, [result])) return { kind: 'fault' };
        path = claimPath(used, candidate, (p) => [p]);
        let data: ArrayBuffer = result.data;
        if (format === '3mf') {
          const built = buildLabelPlates3MF(
            result,
            lineParams.featureColors,
            path.replace(/^labels\/|\.3mf$/g, ''),
            buildThreeMFPrintSettings(printSettings)
          );
          if (isErr(built)) {
            const { error } = built;
            failedLines.push(line);
            errors.push(new Error('errors' in error ? error.errors.join(' ') : error.message));
            onProgress?.({ current: i + 1, total: lines.length });
            continue;
          }
          data = await built.value.arrayBuffer();
        }
        files.push({ path, data });
        if ((result.textOverflowCount ?? 0) > 0) unfitLines.push(line);
      } else {
        const bin = await exportBin(request, lineParams, candidate, used);
        if (bin.fault) return { kind: 'fault' };
        path = bin.path;
        files.push(...bin.files);
        if (bin.overflow) unfitLines.push(line);
      }
      shipped.push({ line, path });
    } catch (error) {
      failedLines.push(line);
      errors.push(error);
    }
    onProgress?.({ current: i + 1, total: lines.length });
  }
  if (signal?.aborted) return { kind: 'cancelled' };

  if (shipped.length === 0) return { kind: 'nothing', failedLines, errors };
  return {
    kind: 'zip',
    zip: packageFilesAsZip(files, [
      { name: 'manifest.txt', content: manifestText(shipped, failedLines, unfitLines) },
    ]),
    fileName: `${baseName}_labels.zip`,
    failedLines,
    errors,
    unfitLines,
  };
}
