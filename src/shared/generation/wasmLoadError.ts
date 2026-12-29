/**
 * Classify geometry-kernel (WASM) load failures for telemetry.
 *
 * The dominant real-world failure is not a code bug: a stale service worker or
 * browser cache serves index.html for a hashed .wasm/chunk URL that no longer
 * exists after a redeploy, so the worker bootstrap or `fetchWasmBinary` aborts.
 * It self-heals on a hard reload. Flagging it lets dashboards separate that
 * self-healing cache class from genuine load regressions — without the flag the
 * two are indistinguishable, and the cache class is invisible because the
 * affected code paths historically swallowed the error.
 */

import type { ScriptAnswer } from '@/shared/generation/workerStartError';

/**
 * Every phrasing a browser uses for "the asset did not arrive".
 *
 * Each engine words this differently and only Chrome's wording was listed, so a
 * Safari or Firefox user hit the same stale bundle, matched nothing, and was
 * left on a dead 3D engine instead of being reloaded onto the current build.
 * Matching is substring and case-sensitive, so the wording has to be exact.
 *
 * Breadth is safe here because {@link isStaleAssetError} is only ever asked
 * about an error that already failed to load the kernel: at that point a bare
 * `Load failed` can only be the asset, and a reload is the right answer whether
 * the cause was a stale hash or a dropped connection.
 */
const STALE_ASSET_SIGNATURES = [
  'not a WebAssembly binary',
  'stale cache or service worker',
  "doesn't start with",
  'script failed to load',
  'WASM fetch failed',
  // Dynamic import of the kernel's glue module. Chrome and Firefox disagree on
  // the verb; `Failed to fetch` alone also covers Chrome's bare fetch failure.
  'Failed to fetch',
  'error loading dynamically imported module',
  'Importing a module script failed',
  // Safari again, when the network layer drops the import mid-flight.
  'Importing a module script is canceled',
  // Safari, when the import's response fails its access check. The kernel is
  // same-origin, so whatever came back was not the asset.
  'Cross-origin script load denied',
  'NetworkError when attempting to fetch resource',
  // Safari's fetch rejection, which carries no detail at all.
  'Load failed',
  // A truncated download: the module declares more bytes than arrived, so
  // compilation walks off the end. Re-fetching is exactly the fix.
  'extends past end of the module',
  // A cached old bundle running on a browser that can't compile an instruction
  // the old build used (e.g. relaxed-SIMD on some Safari/iOS WebKit). Current
  // builds no longer emit it, so seeing it means the client is on stale cached
  // code — recoverable by fetching the latest bundle.
  'relaxed simd instructions not supported',
  // V8's wording for the same thing, below Chrome 114. It must win over the
  // unsupported check's flag wording, which it also contains.
  '--experimental-wasm-relaxed_simd',
] as const;

export function isStaleAssetError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return STALE_ASSET_SIGNATURES.some((sig) => message.includes(sig));
}

/**
 * Every phrasing a browser uses for "I cannot run WebAssembly like this".
 *
 * The kernel is built with SIMD, so a browser without it rejects the binary
 * outright. JSC names the raw byte: 253 is 0xfd, the SIMD prefix, which is how
 * every Safari below 16.4 reports the kernel. V8 names the feature instead.
 * SpiderMonkey names the bytes in hex (`fd c`), and reaches it on current
 * Firefox too when the CPU lacks SSE4.1 or SIMD is switched off in about:config.
 */
const UNSUPPORTED_WASM_SIGNATURES = [
  'invalid opcode',
  'Wasm SIMD unsupported',
  'unrecognized opcode: fd',
  // V8 names the flag for a feature that it does not enable by default, after
  // either "(" or ", ". The kernel needs exception handling, which Chrome 95
  // shipped; an older V8 rejects its tag section.
  'enable with --experimental-wasm-',
  // No `WebAssembly` global at all: the engine runs without a JIT and withholds
  // it (V8's jitless mode, forced by a flag or policy; Safari Lockdown Mode).
  // V8 and SpiderMonkey word the ReferenceError the same way; the second
  // phrasing is JSC's.
  'WebAssembly is not defined',
  "Can't find variable: WebAssembly",
] as const;

/**
 * True when the browser itself cannot run the kernel, whatever build it fetches.
 *
 * The stale check wins: it answers for the wording a *current* build no longer
 * emits (relaxed SIMD), where the client is running old cached code and a
 * reload is the fix. What is left here survives a reload, so the caller owes
 * the user an honest "this browser can't" rather than a retry.
 */
export function isUnsupportedWasmError(error: unknown): boolean {
  if (isStaleAssetError(error)) return false;
  const message = error instanceof Error ? error.message : String(error);
  return UNSUPPORTED_WASM_SIGNATURES.some((sig) => message.includes(sig));
}

/**
 * Reduce a bundler-hashed asset URL to a deploy-stable label.
 *
 * Vite emits content-hashed asset names (e.g. `occt-wasm-DVSq216o.wasm`) whose
 * hash rotates on every build. Embedding the raw URL in a thrown error message
 * makes error tracking's message-based grouping mint a brand-new issue on each
 * deploy for what is really one recurring stale-bundle 404. Collapsing the URL
 * to its hash-stripped basename (`occt-wasm-[hash].wasm`) keeps the useful
 * "which asset" context while grouping every deploy's failure into one issue.
 *
 * The hash segment is the last `-`/`.`-delimited run of ≥8 word chars before
 * the extension (Vite's default `[name]-[hash][ext]`); an unhashed name is
 * returned unchanged.
 */
export function stableAssetName(url: string): string {
  const path = url.split(/[?#]/)[0] ?? url;
  const basename = path.slice(path.lastIndexOf('/') + 1) || path;
  return basename.replace(/([-.])[A-Za-z0-9_]{8,}(\.[A-Za-z0-9]+)$/, '$1[hash]$2');
}

export function answeringServer(response: Pick<Response, 'headers'>): Omit<ScriptAnswer, 'status'> {
  return {
    server: response.headers.get('server')?.split(/[/\s]/)[0] || 'unknown',
    mitigated: response.headers.get('x-vercel-mitigated'),
  };
}

/**
 * The error for a WASM download that the server refused, with the server that
 * answered and any edge mitigation. A refusal from a proxy on the reader's
 * network and one from the edge look the same in the status line alone.
 * Only the product name of the server goes in, so the message keeps grouping.
 */
export function refusedFetchError(
  label: string,
  url: string,
  response: Pick<Response, 'status' | 'statusText' | 'headers'>
): Error {
  const { server, mitigated } = answeringServer(response);
  return new Error(
    `${label} WASM fetch failed: ${response.status} ${response.statusText} ` +
      `(${stableAssetName(url)}, from ${server}${mitigated ? `, mitigated ${mitigated}` : ''})`
  );
}
