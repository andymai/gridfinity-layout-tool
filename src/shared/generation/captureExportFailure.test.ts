import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { captureExportFailure, captureExportFailures } from './captureExportFailure';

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

describe('captureExportFailures', () => {
  const superseded = new Error('Export superseded');
  const first = new Error('no solid');
  const second = new Error('no wire');

  beforeEach(() => vi.mocked(captureException).mockClear());

  it.each<[string, unknown[], Error, number]>([
    ['the first of two', [first, second], first, 2],
    ['the one after a superseded export', [superseded, second], second, 1],
    ['the one between two superseded exports', [superseded, first, superseded], first, 1],
    ['a thrown value that is not an error', ['wasm trap', second], new Error('wasm trap'), 2],
  ])('reports %s, with the count of the failures', (_name, errors, reported, count) => {
    captureExportFailures(errors, CONTEXT);
    expect(vi.mocked(captureException).mock.calls).toEqual([
      [reported, { ...CONTEXT, failed_count: count }],
    ]);
  });

  it.each<[string, unknown[]]>([
    ['no errors', []],
    ['superseded exports only', [superseded, superseded]],
  ])('reports nothing for %s', (_name, errors) => {
    captureExportFailures(errors, CONTEXT);
    expect(captureException).not.toHaveBeenCalled();
  });
});
