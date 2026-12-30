import type { GenerationBridge } from '@/shared/generation/bridge';
import { buildsHosted } from './utils/buildHost';

/** Bounds a wait on a live status left at `generating`. */
const MAX_WAIT_MS = 15_000;

/**
 * Run `build` once it holds the lease for the shared bridge. Undefined says
 * nothing about the design: the wait was too long, `wanted` turned false, or the
 * designer is open or took the bridge. An edit there would wait for this build,
 * because the engine cannot stop in the middle of a step.
 *
 * The imports load on first use, so the eager feature barrel does not carry
 * them into the startup bundle.
 */
export async function buildInBackground<T>(
  wanted: () => boolean,
  build: (bridge: GenerationBridge) => Promise<T>
): Promise<T | undefined> {
  const [{ acquireBridgeLease }, { bridgeManager }] = await Promise.all([
    import('./utils/bridgeLease'),
    import('@/shared/generation/bridge'),
  ]);
  const lease = await acquireBridgeLease('model', undefined, MAX_WAIT_MS);
  if (!lease) return undefined;
  try {
    // After the wait, because an export can replace the bridge during it.
    const bridge = await bridgeManager.acquire();
    try {
      if (!wanted() || !lease.held() || buildsHosted()) return undefined;
      return await build(bridge);
    } finally {
      bridgeManager.release();
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'Generation cancelled') return undefined;
    throw error;
  } finally {
    lease.release();
  }
}
