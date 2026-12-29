import { getUserMessage, isErr } from '@/core/result';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';
import type { ExportFormat, GenerationBridge } from '@/shared/generation/bridge';
import type { ThreeMFObject, ThreeMFPrintSettings } from '@/shared/generation/export';
import { BIN_PIECE_LABEL } from '@/shared/generation/exportUtils';
import { decodeMeshData } from '@/shared/generation/meshAsset';
import { hasMeshFault } from '@/shared/generation/meshFault';
import { resolveMeshAsset } from '@/shared/generation/meshRefs';
import { withSocketNozzle } from '@/shared/generation/socketNozzle';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { buildThreeMFPrintSettings, stlTo3MF } from '@/shared/generation/stlTo3mf';
import type { PrintSettings } from '@/shared/printSettings';
import type { BinParams, ExportFileFormat } from '@/shared/types/bin';
import { wholeBinPartsBedFit } from '@/shared/utils/binSplitFit';
import {
  buildBinDownloadPayload,
  buildMultiObject3MFObjects,
  buildSplit3MFObjects,
  buildSplit3MFPieces,
} from '../utils/binDownloadHelpers';
import type { SplitExportOptions } from '../utils/binDownloadHelpers';
import { exportSplitParts } from '../utils/binParts';
import type { BinSplit } from '../utils/binSplitPlan';
import { estimatePrint } from '../utils/printEstimates';
import type { BatchOutput } from './batchEstimate';
import type { BatchJob } from './batchPlan';

export interface BatchExportSettings {
  readonly format: ExportFileFormat;
  readonly output: BatchOutput;
  readonly printBed: BinSplit['printBed'];
  readonly printSettings: PrintSettings;
  readonly split: SplitExportOptions;
}

/** The files of one job, or its parts for the shared project. */
export interface JobResult {
  readonly files: readonly { readonly path: string; readonly data: ArrayBuffer }[];
  readonly parts: readonly ThreeMFObject[];
  readonly faulty: boolean;
}

type JobBridge = Pick<GenerationBridge, 'exportCombined' | 'exportItem' | 'exportSplitBin'>;
type Piece = { readonly data: ArrayBuffer; readonly label: string };

const filesOnly = (files: JobResult['files'], faulty = false): JobResult => ({
  files,
  parts: [],
  faulty,
});

/** A model of several pieces gets its own folder, where no other model can have a file of the same name. */
function folder(
  stem: string,
  format: ExportFileFormat,
  pieces: readonly Piece[],
  faulty: boolean
): JobResult {
  return filesOnly(
    pieces.map(({ data, label }) => ({
      path: `${stem}/${label === BIN_PIECE_LABEL ? stem : `${stem}_${label}`}.${format}`,
      data,
    })),
    faulty
  );
}

function namedParts(stem: string, parts: readonly ThreeMFObject[], faulty = false): JobResult {
  const named = parts.map((part) => ({
    ...part,
    name: parts.length === 1 ? stem : `${stem} ${part.name}`,
  }));
  return { files: [], parts: named, faulty };
}

/** Packs a model that has one STL and no colors of its own. */
async function singleModel(
  stem: string,
  data: ArrayBuffer,
  { format, output, printSettings }: BatchExportSettings
): Promise<JobResult> {
  if (format !== '3mf') return filesOnly([{ path: `${stem}.${format}`, data }]);
  if (output === 'files') {
    const blob = stlTo3MF(data, printSettings, { name: stem });
    return filesOnly([{ path: `${stem}.3mf`, data: await blob.arrayBuffer() }]);
  }
  const parsed = parseSTLBinary(data);
  if (isErr(parsed)) throw new Error(getUserMessage(parsed.error));
  return namedParts(stem, [{ ...parsed.value, name: stem }]);
}

async function storedMesh(
  { fileStem, source }: BatchJob & { source: { kind: 'mesh' } },
  settings: BatchExportSettings
): Promise<JobResult> {
  const asset = await resolveMeshAsset(source.asset);
  if (asset === null) throw new Error('The stored mesh is missing');
  const decoded = await decodeMeshData(asset.data, asset.triangleCount);
  if (isErr(decoded)) throw new Error(getUserMessage(decoded.error));
  const { positions, indices } = decoded.value;
  const stl = buildSTLBufferFromIndexed(positions, new Float32Array(0), indices, fileStem);
  return singleModel(fileStem, stl, settings);
}

async function bin(
  bridge: JobBridge,
  { fileStem, split }: BatchJob,
  params: BinParams,
  settings: BatchExportSettings
): Promise<JobResult> {
  const { format, output, printBed, printSettings } = settings;
  const project = format === '3mf' && output === 'project';
  const workerFormat: ExportFormat = format === 'step' ? 'step' : 'stl';
  const nozzle = printSettings.nozzleSizeMm;
  const exportParams = withSocketNozzle(params, nozzle);
  const threeMF = (): ThreeMFPrintSettings =>
    buildThreeMFPrintSettings(printSettings, estimatePrint(params, printSettings));
  const isFaulty = (pieces: readonly Piece[]): boolean =>
    workerFormat === 'stl' && pieces.some(({ data }) => hasMeshFault(data));

  if (split) {
    const parts = await exportSplitParts(bridge, exportParams, split, nozzle, workerFormat);
    const all = [...parts.binPieces, ...parts.companionPieces];
    const faulty = isFaulty(all);
    if (project) {
      return namedParts(fileStem, buildSplit3MFObjects(parts, params, settings.split), faulty);
    }
    if (format !== '3mf') return folder(fileStem, format, all, faulty);
    const pieces = await buildSplit3MFPieces(parts, params, fileStem, threeMF(), settings.split);
    return folder(fileStem, format, pieces, faulty);
  }

  const result = await bridge.exportCombined(exportParams, workerFormat, {
    bedFit: wholeBinPartsBedFit(params, nozzle, printBed.widthMm, printBed.depthMm),
  });
  const faulty = isFaulty(result.pieces);
  if (project) {
    const { pieces, faceGroups, lidFaceGroups } = result;
    return namedParts(
      fileStem,
      buildMultiObject3MFObjects(pieces, faceGroups, params, lidFaceGroups),
      faulty
    );
  }
  if (format === 'stl' && result.pieces.length > 1) {
    return folder(fileStem, format, result.pieces, faulty);
  }
  const path = `${fileStem}.${format}`;
  const context =
    format === '3mf' ? { modelName: fileStem, threeMFPrintSettings: threeMF() } : null;
  const { blob } = buildBinDownloadPayload(format, result, params, path, context);
  return filesOnly([{ path, data: await blob.arrayBuffer() }], faulty);
}

/** Builds one model on `bridge` with the builders of the Export dialog. */
export async function exportBatchJob(
  bridge: JobBridge,
  job: BatchJob,
  settings: BatchExportSettings
): Promise<JobResult> {
  const { source, fileStem } = job;
  switch (source.kind) {
    case 'mesh':
      return storedMesh({ ...job, source }, settings);
    case 'item': {
      const { data } = await bridge.exportItem(
        source.item,
        settings.format === 'step' ? 'step' : 'stl'
      );
      return singleModel(fileStem, data, settings);
    }
    case 'bin':
      return bin(bridge, job, source.params, settings);
  }
}
