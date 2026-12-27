import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { captureExportFailure } from './captureExportFailure';

vi.mock('@/shared/analytics/posthog/eventsErrors', { spy: true });

const CONTEXT = { source: 'quick_export', export_format: 'stl' };

describe('captureExportFailure', () => {
  beforeEach(() => vi.mocked(captureException).mockClear());

  it('reports the error with its context', () => {
    const error = new Error('Item export failed: boolean failed');
    captureExportFailure(error, CONTEXT);
    expect(vi.mocked(captureException).mock.calls).toEqual([[error, CONTEXT]]);
  });

  it('reports a thrown value that is not an error', () => {
    captureExportFailure('wasm trap', CONTEXT);
    expect(vi.mocked(captureException).mock.calls).toEqual([[new Error('wasm trap'), CONTEXT]]);
  });

  it('does not report an export that a newer one replaced', () => {
    captureExportFailure(new Error('Export superseded'), CONTEXT);
    expect(captureException).not.toHaveBeenCalled();
  });

  it('reports an export that lost its worker, which nobody asked for', () => {
    captureExportFailure(new Error('Bridge destroyed'), CONTEXT);
    expect(captureException).toHaveBeenCalledTimes(1);
  });
});
