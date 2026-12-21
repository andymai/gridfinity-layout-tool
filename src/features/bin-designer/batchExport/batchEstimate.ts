import type { BinParams, ExportFileFormat } from '@/shared/types/bin';
import { meshTrianglesTotal } from '@/shared/generation/meshAsset';
import { isMagnetStyle, isScrewStyle, isSocketlessBase } from '../types/base';
import type { BatchJob } from './batchPlan';

/** `files` packs one model file for each entry into a ZIP; `project` puts all on plates in one 3MF. */
export type BatchOutput = 'files' | 'project';

export interface JobCost {
  /** Time on one worker. */
  readonly seconds: number;
  /** The STL that the worker builds, also where the file is a 3MF. */
  readonly megabytes: number;
}

export interface BatchEstimate extends JobCost {
  /** The file that the user gets. */
  readonly downloadMb: number;
  /** The browser tab cannot hold this export. */
  readonly tooLarge: boolean;
}

/** Deflated size over STL size. */
const PACKED = 0.26;
const STL_BYTES_PER_TRIANGLE = 50;
const MAX_DOWNLOAD_MB = 1000;
/** A project holds the triangles of every part in memory while it writes one XML file. */
const MAX_PROJECT_STL_MB = 150;

const add = (a: JobCost, seconds: number, megabytes: number): JobCost => ({
  seconds: a.seconds + seconds,
  megabytes: a.megabytes + megabytes,
});

const meshMb = (triangles: number): number => (triangles * STL_BYTES_PER_TRIANGLE) / 1e6;

/** Fitted to measured exports. The feet hold most of the triangles, so height is almost free. */
function binCost(params: BinParams): JobCost {
  const { base, width, depth, height, wallPattern, floorPattern, label, scoop } = params;
  const cells = width * depth;
  let cost: JobCost = { seconds: 0.15, megabytes: 0.08 };
  if (!isSocketlessBase(base.style)) {
    const feet = cells * (base.halfSockets ? 4 : 1);
    cost = add(
      cost,
      feet * (base.lightweight ? 0.06 : 0.005),
      feet * (base.lightweight ? 0.093 : 0.039)
    );
    if (isMagnetStyle(base.style)) {
      cost = add(
        cost,
        cells * (base.lightweight ? 0.11 : 0.003),
        cells * (base.lightweight ? 0.125 : 0.046)
      );
    }
    if (isScrewStyle(base.style)) cost = add(cost, 0, cells * 0.033);
  }
  if (wallPattern.enabled) {
    const field = 2 * (width + depth) * Math.max(0, height - 3);
    cost = add(cost, field * 0.03, field * 0.009);
  }
  if (floorPattern?.enabled) cost = add(cost, cells, cells * 0.12);
  const compartments = new Set(params.compartments.cells).size;
  const fitted = label.enabled || scoop.enabled;
  cost = add(cost, compartments * (fitted ? 0.05 : 0.005), compartments * (fitted ? 0.008 : 0));
  const cutouts = params.cutouts.length;
  return add(cost, cutouts * 0.01, cutouts * 0.02 + meshMb(meshTrianglesTotal(params.meshAssets)));
}

export function jobCost({ source, split }: BatchJob): JobCost {
  switch (source.kind) {
    case 'mesh':
      return { seconds: 0.2, megabytes: meshMb(source.asset.triangleCount) };
    case 'item':
      return { seconds: 1, megabytes: 0.5 };
    case 'bin': {
      const cost = binCost(source.params);
      return split ? add(cost, cost.seconds + split.totalPieceCount * 0.3, 0) : cost;
    }
  }
}

export function estimateBatch(
  jobs: readonly BatchJob[],
  { format, output, workers }: { format: ExportFileFormat; output: BatchOutput; workers: number }
): BatchEstimate {
  let seconds = 0;
  let megabytes = 0;
  let longest = 0;
  for (const job of jobs) {
    const cost = jobCost(job);
    seconds += cost.seconds;
    megabytes += cost.megabytes;
    longest = Math.max(longest, cost.seconds);
  }
  const project = format === '3mf' && output === 'project';
  const downloadMb = megabytes * PACKED;
  return {
    seconds: Math.max(longest, seconds / Math.max(1, Math.min(workers, jobs.length))),
    megabytes,
    downloadMb,
    tooLarge: project ? megabytes > MAX_PROJECT_STL_MB : downloadMb > MAX_DOWNLOAD_MB,
  };
}
