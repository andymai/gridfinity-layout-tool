import { captureException } from '@/shared/analytics/posthog';

/** Has no field for a design's name or content, which must not go into a report. */
interface ExportFailureContext {
  readonly source: string;
  readonly export_format: string;
  /** How many files failed, for an export that can go on without them. */
  readonly failed_count?: number;
}

/** Reports why an export failed, unless a newer export took its place on the bridge. */
export function captureExportFailure(error: unknown, context: ExportFailureContext): void {
  const reason = error instanceof Error ? error : new Error(String(error));
  if (reason.message === 'Export superseded') return;
  captureException(reason, { ...context });
}
