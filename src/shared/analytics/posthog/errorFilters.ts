import { ABANDONED_MESSAGE } from '@/shared/utils/abandon';
import { MISSING_DATABASE_MESSAGE } from '@/shared/utils/missingDatabase';
// Import the leaf module directly, not the `@/shared/webgl` barrel: the barrel
// re-exports WebGLFallback, which imports this analytics package back — a cycle.
import { detectWebGL, webglFailureReason } from '@/shared/webgl/detectWebGL';

/**
 * Browser-extension and platform noise we don't want in PostHog.
 *
 * Extensions (ad blockers, password managers, dev tools, etc.) inject scripts
 * into the page context. When those scripts throw, our `window.onerror` /
 * `unhandledrejection` listeners catch them and PostHog's `capture_exceptions`
 * also auto-captures them — surfacing as errors whose only stack frame points
 * at `init.ts`, looking like our bug. They're not.
 */

/**
 * Stable fingerprint that collapses every unusable-GL-context variant, lost
 * contexts included, into one issue: the same failure is thrown from every
 * canvas mount site (designer, baseplate) with a different stack, and in
 * several wordings (`webglFailureReason`), so message grouping would split it
 * per site and per engine. The name predates context loss; renaming it would
 * split the issue history.
 */
const WEBGL_CONTEXT_FINGERPRINT = 'webgl-context-creation-failed';

/**
 * A lazy route chunk that failed to import, in each engine's wording.
 *
 * Chrome and Firefox append the chunk URL, whose Vite hash rotates every build,
 * so message-based grouping mints a brand-new issue (and a new auto-filed bug)
 * per deploy for what is one recurring stale-bundle miss. Safari's variant
 * carries no URL and groups on its own; it belongs in the same bucket.
 *
 * Deliberately narrower than `isStaleAssetError`, which may answer for bare
 * `Load failed` / `Failed to fetch` because it is only ever asked about an error
 * that already failed to load the kernel. This runs against every exception, so
 * those phrasings would drag genuine API failures into the chunk bucket.
 *
 * Keep in sync with `CHUNK_LOAD_ERROR` in `staleRecovery.ts`, which the error
 * boundaries use to start a recovery for the same class. Inlined rather than
 * imported: a new import edge into this eager module is not worth the bytes
 * against a total-JS budget that sits at its ceiling.
 */
const CHUNK_LOAD_ERROR =
  /(?:Failed to fetch|error loading) dynamically imported module|Importing a module script failed/;

/** Stable fingerprint collapsing every deploy's chunk-load miss into one issue. */
const CHUNK_LOAD_FINGERPRINT = 'chunk-load-failed';

/**
 * The generation worker's by-design reset rejections (`hardResetWorker` in
 * `GenerationBridge.ts`). Their stacks run through a hashed bridge chunk, so
 * message-based grouping mints a fresh issue (and a new auto-filed bug) every
 * time a deploy rotates that hash. Both wordings come from the same
 * timeout-triggered reset; they keep separate buckets because they name
 * different casualties: the timeout wording rejects in-flight exports, the
 * bare wording rejects in-flight mesh imports.
 */
const GENERATION_TIMEOUT_ERROR = 'Worker was reset after a generation timeout';
const GENERATION_TIMEOUT_FINGERPRINT = 'generation-worker-timeout';
const WORKER_RESET_ERROR = 'Worker was reset';
const WORKER_RESET_FINGERPRINT = 'generation-worker-reset';

/**
 * troika-three-text's worker-init failure (see `configureTroikaText.ts`).
 * Its stack points at whichever chunk renders text that session, so
 * message-based grouping mints a fresh issue per deploy. Capture once per
 * session: every subsequent `<Text>` sync in an affected session throws
 * the same error again.
 */
const TROIKA_WORKER_INIT_ERROR =
  'Worker module function was called but `init` did not return a callable function';
const TROIKA_WORKER_INIT_FINGERPRINT = 'troika-worker-init-failed';

/**
 * troika-three-text's bundled webgl-sdf-generator throws this on a WebGL1
 * context that lacks the `ANGLE_instanced_arrays` extension — software-rendered
 * and blocklisted GPUs (see `configureTroikaText.ts`). Its stack runs through
 * the hashed three-render chunk, so message-based grouping mints a fresh issue
 * per deploy. Capture once per session: every later `<Text>` sync in an
 * affected session throws the same error again.
 */
const TROIKA_SDF_INSTANCING_ERROR = 'ANGLE_instanced_arrays not supported';
const TROIKA_SDF_INSTANCING_FINGERPRINT = 'troika-sdf-instancing-unsupported';

/**
 * troika-three-text's font resolver throws `new Error(response.statusText)`
 * when a label-font fetch fails. HTTP/2 responses carry no status text, so the
 * message is empty and the only stable mark is the chunk that troika ships in.
 */
const TROIKA_FONT_FETCH_FINGERPRINT = 'troika-font-data-fetch-failed';
const TROIKA_SOURCE = /three-render|troika-three-text/;

/**
 * The build target down-levels syntax only, so app code calls ES2022 built-ins
 * (`Object.hasOwn`, `Array.prototype.at`) that browsers from before Chrome 93,
 * Safari 15.4 and Firefox 92 lack. Every exception from such a runtime is the
 * missing built-in wherever it first runs, one issue per call site, so they
 * share one fingerprint and one capture per session.
 */
const UNSUPPORTED_RUNTIME_FINGERPRINT = 'unsupported-browser-runtime';

function isBelowRuntimeFloor(): boolean {
  return !('hasOwn' in Object) || !('at' in Array.prototype);
}

/**
 * Per-session capture ceilings.
 *
 * Error tracking has its own monthly exception quota, and one looping client
 * can consume weeks of it: a stale-bundle session averages dozens of
 * chunk-load captures (each doomed retry can be captured both natively and by
 * a boundary), and a single such day has burned most of a month's allowance.
 *
 * A stale bundle is one condition for the whole tab (see lazyWithRetry), so
 * the first chunk-load capture says everything the rest of the session's
 * would. Every other identity keeps enough repeats to triage, then goes
 * quiet for the session.
 */
const SESSION_EXCEPTION_CAP = 10;
const sessionCaptureCounts = new Map<string, number>();
let chunkLoadCaptured = false;
let troikaWorkerInitCaptured = false;
let troikaSdfInstancingCaptured = false;
let troikaFontFetchCaptured = false;
let uncaughtWebGLFailureCaptured = false;
let unsupportedRuntimeCaptured = false;

/** Test seam: clears the per-session capture counters. */
export function resetSessionCaptureCounts(): void {
  sessionCaptureCounts.clear();
  chunkLoadCaptured = false;
  troikaWorkerInitCaptured = false;
  troikaSdfInstancingCaptured = false;
  troikaFontFetchCaptured = false;
  uncaughtWebGLFailureCaptured = false;
  unsupportedRuntimeCaptured = false;
}

/**
 * Deliberate control-flow rejections from the generation bridge, not failures.
 * `prepareExport` rejects a pending export's promise when a newer one supersedes
 * it on the same slot, and `cancelCurrentRequest` rejects the in-flight
 * generation when the user moves on; a caller already onto the newer request
 * leaves that rejection unhandled, so posthog-js auto-captures it. Both messages
 * are exact app-internal literals never shown to a user, so an anchored match is
 * safe to drop outright.
 */
const BRIDGE_CANCELLATION = /^(?:Export superseded|Generation cancelled)$/;

const IGNORED_MESSAGE_PATTERNS: readonly RegExp[] = [
  // Safari Web Extensions message bus
  /No Listener: tabs:/i,
  // Chrome extension API surfaces
  /Invalid call to runtime\.sendMessage/i,
  // A Safari Web Extension's own storage call failing ("Invalid call to
  // browser.storage.local.set(). Exceeded storage quota.", or a "Disk I/O
  // error" reason). Page scripts cannot reach `browser.*`, and these arrive without
  // frames, so the source check never sees them.
  /Invalid call to browser\.[a-z]+\./i,
  /Extension context invalidated/i,
  // Generic same-origin script error from a script we didn't load
  /^Script error\.?$/,
  // Extension content-script DOM observers (very common, never actionable)
  /ResizeObserver loop (limit exceeded|completed with undelivered notifications)/i,
  // Firefox-for-iOS injects a `__firefox__` global and Reader-mode content
  // script into the page; when that injected code throws (e.g. "Can't find
  // variable: __firefox__" or "window.__firefox__.reader" is undefined) our
  // handlers catch it. No app code is involved. Match every variant/fingerprint.
  /__firefox__/,
  // iOS in-app browsers (WKWebView hosts) inject bridge scripts that call
  // `window.webkit.messageHandlers.<handler>.postMessage`. In a frame where the
  // host app didn't register the handler the chain is undefined and the injected
  // script throws. No app code is involved — we never touch `webkit`.
  /webkit\.messageHandlers/,
  // Crypto-wallet extensions inject a script that writes to `window.ethereum`
  // (e.g. resetting `selectedAddress`) before or without defining it, and the
  // throw lands in our handlers. The app never reads or writes `ethereum`.
  /\bwindow\.ethereum\b/,
  // A writing-assistant extension's content script times out its own calls
  // (`appSettingsDistributor.getValue`, `getDictionariesByLanguageId`, ...) and
  // rejects each with a bare string, which posthog-js wraps as a non-Error
  // rejection. The app never rejects with a string. Anchored to a single
  // identifier so a sentence-shaped timeout message still reports.
  /^Non-Error promise rejection captured with value: Request timeout [A-Za-z_$][\w$.]*$/,
  // posthog-js words a rejected plain `{ name, message }` object this way; app
  // code only rejects Error instances. A Safari extension rejects exactly this
  // alongside its `webkit-masked-url` throw, and the rejection carries no frames
  // for the source check to match.
  /^'TimeoutError' captured as exception with message: 'operation timed out'$/,
  // Microsoft's link-scanning browser (Outlook Safe Links) opens a shared link
  // and rejects this from its own automation bridge, with no frames, a burst
  // per visit. The app has no `simulateEvent` and never rejects with a string.
  /^Non-Error promise rejection captured with value: Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+$/,
];

const IGNORED_SOURCE_PATTERNS: readonly RegExp[] = [
  /^(chrome|moz|safari-web|safari)-extension:\/\//,
  // A Safari extension packaged inside a macOS app bundle injects from a
  // `file://` path, not an extension scheme: its script lives under the app's
  // `.appex/` plug-in and a `.safariextension/` resources folder. Scope to
  // those two path segments so local dev `file://` stacks stay reportable.
  /^file:\/\/.*\.(?:appex|safariextension)\//,
  // Safari hides an extension script's real URL behind this placeholder in
  // stack traces, so the page cannot fingerprint which extensions are installed.
  /^webkit-masked-url:\/\//,
];

export function shouldIgnoreError(
  message: string | null | undefined,
  source?: string | null
): boolean {
  if (message) {
    for (const pattern of IGNORED_MESSAGE_PATTERNS) {
      if (pattern.test(message)) return true;
    }
  }
  if (source) {
    for (const pattern of IGNORED_SOURCE_PATTERNS) {
      if (pattern.test(source)) return true;
    }
  }
  return false;
}

interface ExceptionLike {
  type?: string;
  value?: string;
  stacktrace?: {
    frames?: Array<{ function?: string; filename?: string; in_app?: boolean }>;
  };
}

interface ExceptionEventLike {
  event?: string;
  properties?: {
    $exception_list?: ExceptionLike[];
    $exception_values?: string[];
    $exception_fingerprint?: string;
    [key: string]: unknown;
  };
}

/**
 * True when the throw came out of an injected extension script.
 *
 * posthog-js captures these natively and passes stack frames only, with no
 * `ErrorEvent.filename`, so the origin is read from the frames.
 */
function isExtensionSourced(exception: ExceptionLike): boolean {
  return (exception.stacktrace?.frames ?? []).some(
    (f) => f.filename !== undefined && shouldIgnoreError(undefined, f.filename)
  );
}

/**
 * `<Canvas>` kicks off an async `configure()` from a layout effect and neither
 * awaits it nor cancels it on teardown, so unmounting mid-configure leaves its
 * `onCreated` to run against a container ref React has already nulled:
 *
 *   onCreated: state => state.events.connect?.(… : divRef.current)
 *
 * `connect` then calls `addEventListener` on null. The canvas is already gone
 * by then, so nothing user-visible breaks and no app frame appears in the
 * stack — switching designs fast is enough to trigger it.
 *
 * Matched on the frame as well as the message: an app-side listener attached to
 * a null target throws the same words, and that one we want to hear about.
 */
const NULL_LISTENER_TARGET =
  /Cannot read propert(?:y|ies) of null \(reading '?addEventListener'?\)|null is not an object \(evaluating '[^']*\.addEventListener'\)|can't access property "addEventListener", .* is null/;

function isCanvasTeardownRace(exception: ExceptionLike): boolean {
  if (!exception.value || !NULL_LISTENER_TARGET.test(exception.value)) return false;
  // `connect` and `onCreated` are property names on object literals, so they
  // survive minification where the surrounding function names do not.
  return (exception.stacktrace?.frames ?? []).some((f) => f.function?.endsWith('connect') === true);
}

/**
 * WebKit fires `unhandledrejection` for promises the navigation itself killed:
 * leaving a page rejects every in-flight `fetch` with a bare `AbortError`
 * carrying no stack. Chrome swallows those rejections, which is why the class
 * is WebKit-only in tracking — an abort our own code leaked would surface
 * cross-browser. Nothing failed; the user left.
 *
 * Gated on the absence of frames: an AbortError thrown through app code has a
 * stack, and that one we want to hear about.
 */
function isNavigationAbort(exception: ExceptionLike): boolean {
  if (exception.value === undefined || !exception.value.startsWith('AbortError')) return false;
  return (exception.stacktrace?.frames ?? []).length === 0;
}

/**
 * An abort from `abandon`: the code that started the work no longer wants its
 * result, and every app catch handles it. A `fetch` wrapper that code outside
 * the app puts in the page keeps a second promise on the request and can leave
 * it unhandled. Its stack then points at our `abandon` call, but nothing failed.
 */
const ABANDONED_ABORT = `AbortError: ${ABANDONED_MESSAGE}`;

/**
 * A script injected into the page with no file of its own (extensions and
 * in-app browser hosts run code this way) that throws. posthog-js marks its
 * frames `in_app: false`, and the scheme checks in `isExtensionSourced` have no
 * filename to match. A monkey patch that recurses into itself fills a whole
 * stack this way, so the frame count is not a signal.
 *
 * Gated on every frame being fileless: an app throw that runs through an
 * anonymous callback still carries its bundle frames, and that one we want to
 * hear about.
 */
function isInjectedScriptThrow(exception: ExceptionLike): boolean {
  const frames = exception.stacktrace?.frames ?? [];
  if (frames.length === 0) return false;
  return frames.every(
    (f) =>
      f.in_app === false &&
      (f.filename === undefined || f.filename === '' || f.filename === '<anonymous>')
  );
}

/**
 * A throw from one of the scripts that Chrome on iOS runs in every page. WebKit
 * names the page as their file, so a frame looks like an inline script of ours.
 *
 * Only in Chrome on iOS: Safari has the same engine and none of these scripts,
 * so a fault in a real inline script still reports from there.
 */
function isChromeIosScriptThrow(exception: ExceptionLike): boolean {
  if (!navigator.userAgent.includes('CriOS/')) return false;
  const frames = exception.stacktrace?.frames ?? [];
  return (
    frames.length > 0 &&
    frames.every(
      (f) =>
        f.filename?.startsWith(`${location.origin}/`) === true &&
        !/\.js$/.test(f.filename.split(/[?#]/)[0])
    )
  );
}

/**
 * posthog-js's own transport: its fetch aborts after `request_timeout` with an
 * `AbortError` whose message it prefixes itself, and `capture_exceptions`
 * catches that rejection like any other. An analytics request that timed out is
 * not an app failure, and the library retries it anyway.
 *
 * It rejects with a plain Error named `AbortError`, and posthog-js records a
 * plain Error's value as the bare message; only a DOMException's value carries
 * its name as a prefix, which is what `isNavigationAbort` matches.
 */
const POSTHOG_TRANSPORT_TIMEOUT = /^PostHog request timed out/;

/**
 * PostHog `before_send` hook. Drops `$exception` events whose **primary**
 * exception matches the extension/noise filters, a deliberate bridge
 * cancellation, the R3F canvas teardown race, a stackless navigation abort, an
 * abandoned abort, a fileless injected-script throw, a throw from a script of
 * Chrome on iOS, or posthog-js's own request timeout;
 * collapses a below-floor runtime's errors into one capture per session;
 * dedupes the WebGL context-creation
 * burst, pins chunk-load failures to one fingerprint and captures them once
 * per session, caps every exception identity's captures per session, and
 * passes everything else through unchanged.
 *
 * Only the first entry in `$exception_list` / `$exception_values` is
 * checked. Subsequent entries are `Error.cause` chains — if a real app
 * error wrapped extension noise as a cause, we want to keep the event.
 *
 * WebGL context-creation failures get two treatments here:
 *  - A pinned `$exception_fingerprint` so the same message thrown from
 *    different canvas mount sites (each with its own stack) groups into one
 *    issue instead of fragmenting per-site.
 *  - Capture-once-per-session: once `WebGLErrorBoundary` has caught the failure
 *    and flipped detection to unavailable (`markWebGLUnavailable`), the canvas
 *    won't re-mount and the fallback is already showing — so every later throw
 *    in the burst is pure noise. Gate on that same flag and drop them.
 *
 * Typed loosely (input ExceptionEventLike | null, returning same shape) so
 * posthog-js's BeforeSendFn signature accepts it — it passes CaptureResult,
 * which structurally satisfies ExceptionEventLike for the fields we read.
 */
export function filterExceptionForPosthog(
  event: ExceptionEventLike | null
): ExceptionEventLike | null {
  if (!event) return event;
  if (event.event !== '$exception') return event;
  const primaryException = event.properties?.$exception_list?.[0];
  const primary = primaryException?.value ?? event.properties?.$exception_values?.[0];
  if (shouldIgnoreError(primary)) return null;
  if (primary !== undefined && BRIDGE_CANCELLATION.test(primary)) return null;
  if (primaryException && isExtensionSourced(primaryException)) return null;
  if (primaryException && isCanvasTeardownRace(primaryException)) return null;
  if (primaryException && isNavigationAbort(primaryException)) return null;
  if (primary === ABANDONED_ABORT || primary === MISSING_DATABASE_MESSAGE) return null;
  if (primaryException && isInjectedScriptThrow(primaryException)) return null;
  if (primaryException && isChromeIosScriptThrow(primaryException)) return null;
  if (primary !== undefined && POSTHOG_TRANSPORT_TIMEOUT.test(primary)) return null;

  if (isBelowRuntimeFloor()) {
    if (unsupportedRuntimeCaptured) return null;
    unsupportedRuntimeCaptured = true;
    event.properties = {
      ...event.properties,
      $exception_fingerprint: UNSUPPORTED_RUNTIME_FINGERPRINT,
    };
    return event;
  }

  const primarySource = (primaryException?.stacktrace?.frames ?? [])
    .map((f) => f.filename ?? '')
    .join('\n');
  if (primary !== undefined && webglFailureReason(primary, primarySource) !== null) {
    // Detection already unavailable → the boundary handled this and we've
    // captured (or intentionally dropped) the first one; mute the rest.
    if (!detectWebGL().available) return null;
    // A lost context throws from the render loop on every frame, outside any
    // React boundary, so detection keeps reading available until the context
    // guard's grace period ends, or for good when Safari never fires
    // `webglcontextlost`. The boundary's own capture still goes through: it is
    // the record that the fallback showed.
    if (event.properties?.boundary !== 'webgl') {
      if (uncaughtWebGLFailureCaptured) return null;
      uncaughtWebGLFailureCaptured = true;
    }
    event.properties = {
      ...event.properties,
      $exception_fingerprint: WEBGL_CONTEXT_FINGERPRINT,
    };
  }

  if (primary !== undefined && CHUNK_LOAD_ERROR.test(primary)) {
    if (chunkLoadCaptured) return null;
    chunkLoadCaptured = true;
    event.properties = {
      ...event.properties,
      $exception_fingerprint: CHUNK_LOAD_FINGERPRINT,
    };
  }

  if (primary !== undefined && primary.includes(TROIKA_WORKER_INIT_ERROR)) {
    if (troikaWorkerInitCaptured) return null;
    troikaWorkerInitCaptured = true;
    event.properties = {
      ...event.properties,
      $exception_fingerprint: TROIKA_WORKER_INIT_FINGERPRINT,
    };
  }

  if (primary !== undefined && primary.includes(TROIKA_SDF_INSTANCING_ERROR)) {
    if (troikaSdfInstancingCaptured) return null;
    troikaSdfInstancingCaptured = true;
    event.properties = {
      ...event.properties,
      $exception_fingerprint: TROIKA_SDF_INSTANCING_FINGERPRINT,
    };
  }

  if (primary === '' && TROIKA_SOURCE.test(primarySource)) {
    if (troikaFontFetchCaptured) return null;
    troikaFontFetchCaptured = true;
    event.properties = {
      ...event.properties,
      $exception_fingerprint: TROIKA_FONT_FETCH_FINGERPRINT,
    };
  }

  // Longer message first: the timeout wording contains the bare reset wording.
  if (primary !== undefined && primary.includes(GENERATION_TIMEOUT_ERROR)) {
    event.properties = {
      ...event.properties,
      $exception_fingerprint: GENERATION_TIMEOUT_FINGERPRINT,
    };
  } else if (primary !== undefined && primary.includes(WORKER_RESET_ERROR)) {
    event.properties = {
      ...event.properties,
      $exception_fingerprint: WORKER_RESET_FINGERPRINT,
    };
  }

  // Pinned fingerprints group reliably; everything else keys on type + message
  // prefix, which is stable enough to recognize a loop even though the
  // server-side fingerprint isn't known at capture time.
  const identity =
    event.properties?.$exception_fingerprint ??
    `${primaryException?.type ?? ''}:${primary?.slice(0, 120) ?? ''}`;
  const captured = (sessionCaptureCounts.get(identity) ?? 0) + 1;
  sessionCaptureCounts.set(identity, captured);
  if (captured > SESSION_EXCEPTION_CAP) return null;

  return event;
}
