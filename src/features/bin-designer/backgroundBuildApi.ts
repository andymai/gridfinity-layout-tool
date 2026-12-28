/**
 * Run `build` once it holds the lease for the shared bridge, so that it cancels
 * no other background build and none cancels it. It runs again after a live
 * build that took the bridge from it. The lease loads on first use, so the eager
 * feature barrel does not carry it into the startup bundle.
 */
export async function buildInBackground<T>(build: () => Promise<T>): Promise<T> {
  const { acquireBridgeLease, liveGenerating } = await import('./utils/bridgeLease');
  for (;;) {
    const lease = await acquireBridgeLease('background');
    try {
      // A live build that started in the tick since the grant must not be cancelled.
      if (!liveGenerating()) return await build();
    } catch (error) {
      const cancelled = error instanceof Error && error.message === 'Generation cancelled';
      if (!cancelled || !liveGenerating()) throw error;
    } finally {
      lease?.release();
    }
  }
}
