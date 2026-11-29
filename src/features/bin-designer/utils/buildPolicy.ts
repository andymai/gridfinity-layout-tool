import { MAX_TIMEOUT_MS, PREVIEW_TIMEOUT_SAFETY } from '@/shared/generation/bridge';
import type { GenerationBridge } from '@/shared/generation/bridge';
import type { BinParams } from '../types';

/** The draft kernel cannot round the rim of a bin with no stacking lip. */
export function draftBridgeFor(
  params: BinParams,
  draft: GenerationBridge | null
): GenerationBridge | null {
  if (!draft || draft.isDestroyed) return null;
  return params.base.rimFillet && !params.base.stackingLip ? null : draft;
}

/**
 * When the device-aware estimate says the exact would pass the preview time
 * ceiling on this device, running it burns the whole budget and then resets
 * the worker. The draft is then the final preview; export still builds the
 * exact on its own, larger budget.
 */
export function buildsDraftOnly(
  predictedMs: number | null,
  draft: GenerationBridge | null
): boolean {
  return draft !== null && predictedMs !== null && predictedMs > MAX_TIMEOUT_MS;
}

/**
 * A slow device gets headroom over its own measured cost even when the static
 * budget, tuned on a faster machine, is tighter.
 */
export function exactTimeoutFloorMs(predictedMs: number | null): number {
  return predictedMs !== null ? predictedMs * PREVIEW_TIMEOUT_SAFETY : 0;
}
