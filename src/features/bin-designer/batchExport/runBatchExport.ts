import type { GenerationBridge, WorkerPool } from '@/shared/generation/bridge';
import { buildLayoutProjectFile } from '@/shared/generation/buildProjectFile';
import { TooManyColorsError, exceedsColorLimit } from '@/shared/generation/export';
import type { ThreeMFObject } from '@/shared/generation/export';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { ZipBlobWriter } from '@/shared/generation/zipBlobWriter';
import { getErrorCode } from '@/shared/utils/errors';
import { isRetryableExport } from '../utils/exportWithResilience';
import { estimatePrint } from '../utils/printEstimates';
import { jobCost } from './batchEstimate';
import type { BatchJob } from './batchPlan';
import { exportBatchJob } from './exportBatchJob';
import type { BatchExportSettings, JobResult } from './exportBatchJob';

export class DesignTooManyColorsError extends Error {
  override readonly name = 'DesignTooManyColorsError';
}

export interface BatchFailure {
  readonly id: string;
  readonly name: string;
  readonly error: unknown;
}

export interface BatchProgress {
  readonly done: number;
  readonly total: number;
  /** The finished share of the estimated work, from 0 to 1. */
  readonly fraction: number;
}

export interface BatchExportRequest {
  readonly jobs: readonly BatchJob[];
  readonly settings: BatchExportSettings;
  /** The name of the download, without its extension. */
  readonly baseName: string;
  readonly pool: Pick<WorkerPool, 'onEachWorker'>;
  readonly onProgress?: (progress: BatchProgress) => void;
  readonly signal?: AbortSignal;
}

export interface BatchExportResult {
  /** Null when every model failed. */
  readonly file: { readonly blob: Blob; readonly fileName: string } | null;
  readonly failed: readonly BatchFailure[];
  readonly faulty: readonly string[];
  /** The plates of a project, or 0. */
  readonly plateCount: number;
  /** The parts of a project that no plate holds. */
  readonly oversize: readonly string[];
}

/**
 * One more try helps where the worker was the problem: a bridge replaces a
 * worker that crashed or ran out of memory, and a long queue fills a heap that
 * one model alone does not. A timeout would only take the same time again, and
 * the bridge itself runs a whole bin again after it ran out of memory.
 */
function helpsToRetry({ source, split }: BatchJob, error: unknown): boolean {
  if (!(error instanceof Error) || !isRetryableExport(error)) return false;
  const code = getErrorCode(error);
  if (code === 'OUT_OF_MEMORY') return source.kind !== 'bin' || split !== null;
  return code !== 'TIMEOUT';
}

async function exportWithRetry(
  bridge: GenerationBridge,
  job: BatchJob,
  settings: BatchExportSettings
): Promise<JobResult> {
  try {
    return await exportBatchJob(bridge, job, settings);
  } catch (error) {
    if (!helpsToRetry(job, error)) throw error;
    return exportBatchJob(bridge, job, settings);
  }
}

function stopIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
}

/**
 * Builds many models and packs them into one download. The workers take from
 * one queue, the longest jobs first, and a model that fails does not stop the
 * others. A file that does not fit in the download stops the whole run.
 */
export async function runBatchExport({
  jobs,
  settings,
  baseName,
  pool,
  onProgress,
  signal,
}: BatchExportRequest): Promise<BatchExportResult> {
  const zip = new ZipBlobWriter();
  const parts = new Map<BatchJob, readonly ThreeMFObject[]>();
  const failed: BatchFailure[] = [];
  const faultyJobs = new Set<BatchJob>();
  const costs = new Map(jobs.map((job) => [job, jobCost(job).seconds]));
  const costOf = (job: BatchJob): number => costs.get(job) ?? 0;
  const totalCost = jobs.reduce((sum, job) => sum + costOf(job), 0);
  let done = 0;
  let spent = 0;
  const report = (): void =>
    onProgress?.({ done, total: jobs.length, fraction: totalCost > 0 ? spent / totalCost : 0 });

  const keep = async (job: BatchJob, result: JobResult): Promise<void> => {
    if (result.faulty) faultyJobs.add(job);
    if (result.parts.length > 0) parts.set(job, result.parts);
    for (const { path, data } of result.files) await zip.add(path, data);
  };

  report();
  const queue = [...jobs].sort((a, b) => costOf(b) - costOf(a)).values();
  const packingErrors: unknown[] = [];
  await pool.onEachWorker(async (bridge) => {
    for (const job of queue) {
      if (signal?.aborted || packingErrors.length > 0) return;
      let result: JobResult | null = null;
      try {
        result = await exportWithRetry(bridge, job, settings);
      } catch (error) {
        failed.push({ id: job.id, name: job.name, error });
      }
      try {
        if (result) await keep(job, result);
      } catch (error) {
        packingErrors.push(error);
        return;
      }
      done++;
      spent += costOf(job);
      report();
    }
  });
  stopIfCancelled(signal);
  if (packingErrors.length > 0) {
    throw new Error('Could not pack the download', { cause: packingErrors[0] });
  }

  const faulty = jobs
    .filter((job) => faultyJobs.has(job))
    .map(({ name, fileStem }) =>
      jobs.filter((job) => job.name === name).length > 1 ? fileStem : name
    );

  if (parts.size > 0) {
    const built = jobs.filter((job) => parts.has(job));
    const { printSettings, printBed } = settings;
    let printTimeMinutes = 0;
    let gramsFilament = 0;
    for (const { source } of built) {
      if (source.kind !== 'bin') continue;
      const estimate = estimatePrint(source.params, printSettings);
      printTimeMinutes += estimate.printTimeMinutes;
      gramsFilament += estimate.gramsFilament;
    }
    const project = await buildLayoutProjectFile(
      built.flatMap((job) => parts.get(job) ?? []),
      {
        name: baseName,
        bedWidthMm: printBed.widthMm,
        bedDepthMm: printBed.depthMm,
        printSettings: buildThreeMFPrintSettings(printSettings, {
          printTimeMinutes,
          gramsFilament,
        }),
      }
    ).catch((error: unknown) => {
      const tooManyInOne = [...parts.values()].some((objects) =>
        exceedsColorLimit(objects.map(({ colorConfig }) => colorConfig))
      );
      if (!(error instanceof TooManyColorsError) || !tooManyInOne) throw error;
      throw new DesignTooManyColorsError(error.message, { cause: error });
    });
    stopIfCancelled(signal);
    if (project) {
      return {
        file: { blob: new Blob([project.data]), fileName: `${baseName}.3mf` },
        failed,
        faulty,
        plateCount: project.plateCount,
        oversize: project.oversizeNames,
      };
    }
  }
  const file = zip.fileCount > 0 ? { blob: zip.finish(), fileName: `${baseName}.zip` } : null;
  return { file, failed, faulty, plateCount: 0, oversize: [] };
}
