import { describe, expect, it, vi } from 'vitest';
import type { MetricSample } from '@/shared/analytics/posthog/recordMetric';

const recordMetric = vi.hoisted(() => vi.fn<(sample: MetricSample) => void>());
vi.mock('@/shared/analytics/posthog/recordMetric', () => ({ recordMetric }));

import { recordMeshCache } from './meshCacheMetric';

describe('recordMeshCache', () => {
  it('counts a lookup by kind, cache layer and result', () => {
    recordMeshCache('item', 'persisted', false);
    recordMeshCache('bin', 'memory', true);

    expect(recordMetric.mock.calls.map(([sample]) => sample)).toEqual([
      {
        type: 'count',
        name: 'generation.cache',
        value: 1,
        attributes: { kind: 'item', cache: 'persisted', result: 'miss' },
      },
      {
        type: 'count',
        name: 'generation.cache',
        value: 1,
        attributes: { kind: 'bin', cache: 'memory', result: 'hit' },
      },
    ]);
  });
});
