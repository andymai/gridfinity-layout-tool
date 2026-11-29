import { recordMetric } from '@/shared/analytics/posthog/recordMetric';

/** The kinds that have a mesh cache: the bridge's result cache and the persisted one. */
export type MeshCacheKind = 'bin' | 'baseplate' | 'item';

export type MeshCacheLayer = 'memory' | 'persisted';

/** Kept apart from `generationMetrics`, which loads lazily, because the persisted cache is read at startup. */
export function recordMeshCache(kind: MeshCacheKind, cache: MeshCacheLayer, hit: boolean): void {
  recordMetric({
    type: 'count',
    name: 'generation.cache',
    value: 1,
    attributes: { kind, cache, result: hit ? 'hit' : 'miss' },
  });
}
