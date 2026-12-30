import type { ProjectFileResult } from '@/shared/generation/buildProjectFile';
import { FORMAT_EXTENSIONS, FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import type { BaseplateExportPieces } from './buildBaseplateExportPieces';
import { buildPlateProject } from './plateProject';
import type { PlateProjectRequest } from './plateProject';

/** Past this, the worker has stalled. */
const TIMEOUT_MS = 60_000;

/** Null when the worker does not start or fails. */
function buildInWorker(request: PlateProjectRequest): Promise<ProjectFileResult | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./plateProject.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(null);
      return;
    }
    const settle = (project: ProjectFileResult | null): void => {
      clearTimeout(timer);
      worker.terminate();
      resolve(project);
    };
    const timer = setTimeout(() => settle(null), TIMEOUT_MS);
    worker.onmessage = ({ data }: MessageEvent<ProjectFileResult | null>) => settle(data);
    worker.onerror = (event) => {
      event.preventDefault();
      settle(null);
    };
    worker.postMessage(request);
  });
}

/** A split plate as one 3MF project, from pieces that were built as STL. */
export async function plateProjectDownload(
  { pieces, baseNameNoExt, archiveNameNoExt }: BaseplateExportPieces,
  bed: Pick<PlateProjectRequest, 'bedWidthMm' | 'bedDepthMm' | 'printSettings'>
): Promise<{
  readonly blob: Blob;
  readonly fileName: string;
  readonly oversizeNames: readonly string[];
}> {
  const request: PlateProjectRequest = {
    ...bed,
    name: baseNameNoExt,
    parts: pieces
      .map(({ label, data, copies }) => ({ name: label, stl: data, copies }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
  };
  // A build on the page also gives the reason for a failure.
  const project = (await buildInWorker(request)) ?? (await buildPlateProject(request));
  return {
    blob: new Blob([project.data], { type: FORMAT_MIME_TYPES['3mf'] }),
    fileName: `${archiveNameNoExt ?? baseNameNoExt}${FORMAT_EXTENSIONS['3mf']}`,
    oversizeNames: project.oversizeNames,
  };
}
