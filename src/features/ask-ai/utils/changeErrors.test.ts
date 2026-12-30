import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storageCorrupted, storageUnavailable } from '@/core/result';
import { markStorageErrorReported } from '@/core/storage/backends/openSingleton';
import { reportChangeError, reportUnread } from '@/features/ask-ai/utils/changeErrors';
import type * as EventsErrors from '@/shared/analytics/posthog/eventsErrors';

const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', async (importOriginal) => ({
  ...(await importOriginal<typeof EventsErrors>()),
  captureException: captured,
}));

const context = { source: 'ask_ai_prepare_change', tool: 'rename' } as const;

describe('change errors', () => {
  beforeEach(() => {
    captured.mockReset();
  });

  it('turns a thrown value into an error', () => {
    reportChangeError(context.source, context.tool, 'broken');
    expect(captured).toHaveBeenCalledExactlyOnceWith(new Error('broken'), context);
  });

  it('reports the code of a storage error that has no cause, and not its key', () => {
    reportUnread(context.source, context.tool, storageCorrupted('layout-desk'));
    expect(captured).toHaveBeenCalledExactlyOnceWith(new Error('STORAGE_CORRUPTED'), context);
  });

  it('leaves out an error that storage reported itself', () => {
    const lost = new Error('lost');
    markStorageErrorReported(lost);
    reportChangeError(context.source, context.tool, lost);
    reportUnread(context.source, context.tool, storageUnavailable('indexedDB', lost));
    expect(captured).not.toHaveBeenCalled();
  });
});
