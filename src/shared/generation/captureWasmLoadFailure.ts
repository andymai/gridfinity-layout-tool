/**
 * Report a geometry-kernel (WASM) load failure to error tracking.
 *
 * Both the bin-designer and baseplate preview paths drive the user-visible
 * "Failed to load 3D engine" state but historically swallowed the underlying
 * error, so these failures were invisible to error tracking and only showed in
 * session replay. This centralizes the capture with the kernel name and a
 * stale-asset flag so the self-healing cache class can be split from genuine
 * load regressions.
 */

import { captureException } from '@/shared/analytics/posthog';
import { getActiveKernel } from '@/shared/generation/bridge';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { isStaleAssetError, isUnsupportedWasmError } from './wasmLoadError';
import { WorkerStartError } from '@/shared/generation/workerStartError';

type WasmLoadSurface = 'bin_designer_preview' | 'baseplate_preview';

function startFailureProperties(error: unknown): Record<string, string | number | null> {
  if (!(error instanceof WorkerStartError)) return {};
  const { lastStep, script } = error;
  return {
    last_step: lastStep,
    ...(script && {
      script_status: script.status,
      script_server: script.server,
      script_mitigated: script.mitigated,
    }),
  };
}

export function captureWasmLoadFailure(error: unknown, surface: WasmLoadSurface): void {
  const staleAsset = isStaleAssetError(error);
  // Mutually exclusive by construction — isUnsupportedWasmError defers to the
  // stale check — so at most one fingerprint below is ever applied.
  const unsupportedBrowser = isUnsupportedWasmError(error);
  captureException(error instanceof Error ? error : new Error(String(error)), {
    surface,
    kernel: getActiveKernel(),
    stale_asset: staleAsset,
    unsupported_browser: unsupportedBrowser,
    ...startFailureProperties(error),
    // Stale-bundle failures self-heal (see handleWasmLoadFailure) and recur on
    // every deploy. Pin the whole self-healing class to one stable fingerprint
    // so a per-deploy hashed asset name — in the message or a stack frame — can't
    // splinter it into a fresh error-tracking issue each release. Genuine (non-
    // stale) load regressions keep their default per-message grouping.
    ...(staleAsset ? { $exception_fingerprint: 'wasm-load-stale-asset' } : {}),
    // Same splintering, different cause: the compile error names the byte
    // offset and function index where the engine gave up, and both move with
    // every kernel build, so one unsupported browser mints a fresh issue per
    // deploy. Nothing about the client changed between them.
    ...(unsupportedBrowser ? { $exception_fingerprint: 'wasm-unsupported-browser' } : {}),
  });
}

/**
 * Report a kernel load failure and, when it looks like a stale cached bundle,
 * self-heal: drop the stale caches + service worker and hard-reload to the
 * latest build (once per session). Use this from the preview load paths so a
 * returning user on an old bundle recovers on the spot instead of staring at a
 * dead "Failed to load 3D engine" state.
 */
export function handleWasmLoadFailure(error: unknown, surface: WasmLoadSurface): void {
  captureWasmLoadFailure(error, surface);
  if (isStaleAssetError(error)) {
    void recoverStaleBundle(`wasm_load_failure:${surface}`, { dropWasmCache: true });
  }
}
