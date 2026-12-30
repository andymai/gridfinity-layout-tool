import type { StorageError } from '@/core/result';
import { isReportedStorageError } from '@/core/storage';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';

export type ChangeErrorSource = 'ask_ai_prepare_change' | 'ask_ai_apply_change';

export function reportChangeError(source: ChangeErrorSource, tool: string, error: unknown): void {
  if (isReportedStorageError(error)) return;
  captureException(error instanceof Error ? error : new Error(String(error)), { source, tool });
}

export const reportUnread = (source: ChangeErrorSource, tool: string, error: StorageError): void =>
  reportChangeError(source, tool, error.cause ?? new Error(error.code));
