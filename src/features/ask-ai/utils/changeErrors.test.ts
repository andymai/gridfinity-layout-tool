import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storageUnavailable } from '@/core/result';
import { markStorageErrorReported } from '@/core/storage/backends/openSingleton';
import { reportChangeError, reportUnread } from '@/features/ask-ai/utils/changeErrors';

const captured = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: captured }));

const context = { source: 'ask_ai_prepare_change', tool: 'rename' } as const;

describe('change errors', () => {
  beforeEach(() => {
    captured.mockReset();
  });

  it('turns a thrown value into an error', () => {
    reportChangeError(context.source, context.tool, 'broken');
    expect(captured).toHaveBeenCalledExactlyOnceWith(new Error('broken'), context);
  });

  it('leaves out an error that storage reported itself', () => {
    const lost = new Error('lost');
    markStorageErrorReported(lost);
    reportChangeError(context.source, context.tool, lost);
    reportUnread(context.source, context.tool, storageUnavailable('indexedDB', lost));
    expect(captured).not.toHaveBeenCalled();
  });
});
