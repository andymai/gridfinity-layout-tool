import { captureException } from '@/shared/analytics/posthog';

/** Has no field for a design's name or content, which must not go into a report. */
interface ExportFailureContext {
  readonly source: string;
  readonly export_format: string;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** A newer export took the place of this one on the bridge, so nothing failed. */
export function isSupersededExport(error: unknown): boolean {
  return toError(error).message === 'Export superseded';
}

export function captureExportFailure(error: unknown, context: ExportFailureContext): void {
  if (isSupersededExport(error)) return;
  captureException(toError(error), { ...context });
}

/** One report for an export that went on without the files that failed: the first error and their count. */
export function captureExportFailures(
  errors: readonly unknown[],
  context: ExportFailureContext
): void {
  const failures = errors.filter((error) => !isSupersededExport(error));
  if (failures.length === 0) return;
  captureException(toError(failures[0]), { ...context, failed_count: failures.length });
}
