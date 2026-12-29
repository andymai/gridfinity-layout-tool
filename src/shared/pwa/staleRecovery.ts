/**
 * One-shot self-heal for a client whose cached bundle has actually failed.
 *
 * The PWA's normal updater (`usePWAUpdate`) fixes the *next* load: a returning
 * user is served the old precached shell + old runtime-cached wasm, so the
 * current page can fail (e.g. kernel init) before any update applies. This
 * recovers the *current* visit: drop the precache (plus the wasm cache, for a
 * caller that implicates it), unregister the service worker (so the reload
 * bypasses it and fetches the latest from the network), then hard-reload.
 *
 * Guarded by a sessionStorage flag so a genuinely broken new bundle can't loop.
 * The flag is scoped to the build that set it: a reload that lands on a newer
 * build has nothing to loop on, so the next deploy's miss can recover again. On
 * the same build it holds for `GUARD_WINDOW_MS`, so a reload that came back to
 * the same build (e.g. one the old worker still served) is not a dead end for
 * the rest of the tab.
 *
 * MUST stay wired to observed breakage, never to a version comparison. A
 * boot-time `gitSha !== __GIT_SHA__` test used to trigger this as well, which at
 * several deploys a day fired for nearly every returning visitor — throwing away
 * warm caches and forcing a full reload mid-session on deploys where nothing was
 * wrong. Removing that interruption is all the removal was shown to buy: a
 * two-build deploy-skew reproduction found no asset 404s either with the check
 * or without it, so it was never established as a cause of the load failures it
 * was written to repair.
 * `handleWasmLoadFailure` is the correct shape: it recovers only when a load has
 * already failed with a stale-asset error.
 *
 * Which caches count as suspect is the caller's call (`dropWasmCache`): a kernel
 * failure implicates the wasm binary, a route-chunk failure does not, and the
 * wasm cache holds multiple megabytes whose hash usually survives a deploy.
 */

import { useToastStore } from '@/core/store/toast';
import { getStaticTranslation } from '@/i18n';
import { getPosthogInstance } from '@/shared/analytics/posthog/init';
import { timeoutSignal } from '@/shared/utils/timeoutSignal';
import { PRECACHE_PREFIX, WASM_CACHE } from './cacheNames';
import { saveEdits, saveEditsOrAsk } from './saveBeforeReload';

/** sessionStorage key — set when an automatic recovery starts. */
export const STALE_RECOVERY_FLAG = 'pwa-stale-recovery-done';

const GUARD_WINDOW_MS = 10 * 60 * 1000;
const SERVER_WAIT_MS = 5_000;
const NO_SERVER_REUSE_MS = 1_000;

/**
 * How long a caller waits for the recovery reload. A `beforeunload` prompt the
 * user cancels keeps the page alive, so the in-flight state ends here too.
 */
export const RELOAD_GRACE_MS = 30_000;

interface GuardRecord {
  readonly sha: string;
  readonly at: number;
}

type Outcome = 'started' | 'declined' | 'noServer';

// Inlined in `errorFilters.ts` too, which cannot import this module.
const CHUNK_LOAD_ERROR =
  /(?:Failed to fetch|error loading) dynamically imported module|Importing a module script failed/;

/** A lazy chunk that failed to import — the returning-user stale-bundle miss. */
export function isChunkLoadError(error: unknown): boolean {
  return error instanceof Error && CHUNK_LOAD_ERROR.test(error.message);
}

// Module state, not sessionStorage: it must die with the page, so a reload that
// lands on the same broken build is refused by the guard instead of suspending.
let recoveryInFlight: Promise<Outcome> | null = null;
let lastNoServerAt = -Infinity;
let leaving: Promise<void> | null = null;
let endLeaving = (): void => {};
let leaveTimer: ReturnType<typeof setTimeout> | undefined;

function noteLeaving(): void {
  leaving ??= new Promise((resolve) => {
    endLeaving = () => {
      leaving = null;
      resolve();
    };
  });
  clearTimeout(leaveTimer);
  const startWaitAfterPrompt = (): void => {
    leaveTimer = setTimeout(endLeaving, RELOAD_GRACE_MS);
  };
  leaveTimer = setTimeout(startWaitAfterPrompt, 0);
}

function opensInThisTab(event: MouseEvent): boolean {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) return false;
  if (!(event.target instanceof Element)) return false;
  const link = event.target.closest<HTMLAnchorElement>('a[href]:not([href^="#"], [download])');
  return link !== null && (link.target === '' || link.target === '_self');
}

function noteLinkClickWithoutBeforeunload(event: MouseEvent): void {
  if (opensInThisTab(event)) noteLeaving();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', noteLeaving);
  window.addEventListener('click', noteLinkClickWithoutBeforeunload);
}

async function whilePageStays(step: () => Promise<boolean>): Promise<boolean> {
  for (;;) {
    await leaving;
    const result = await step();
    if (leaving === null) return result;
  }
}

function guardHolds(): boolean {
  try {
    const raw = sessionStorage.getItem(STALE_RECOVERY_FLAG);
    if (raw === null) return false;
    const { sha, at } = JSON.parse(raw) as Partial<GuardRecord>;
    return sha === __GIT_SHA__ && typeof at === 'number' && Date.now() - at < GUARD_WINDOW_MS;
  } catch {
    return false;
  }
}

function markRecovered(): void {
  try {
    const record: GuardRecord = { sha: __GIT_SHA__, at: Date.now() };
    sessionStorage.setItem(STALE_RECOVERY_FLAG, JSON.stringify(record));
  } catch {
    // best-effort — if storage is unavailable we accept the small loop risk
  }
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine;
}

async function serverAnswers(): Promise<boolean> {
  try {
    const { status } = await fetch('/version.json', {
      cache: 'no-store',
      signal: timeoutSignal(SERVER_WAIT_MS),
    });
    return status < 500;
  } catch {
    // no answer is the result
    return false;
  }
}

function showRetryMessage(reason: string, options: RecoverOptions): void {
  useToastStore.getState().addToast({
    message: getStaticTranslation('errorBoundary.noServer'),
    type: 'error',
    duration: 0,
    key: 'stale-recovery-no-server',
    action: {
      label: getStaticTranslation('errorBoundary.tryAgain'),
      onClick: () => void recoverStaleBundle(reason, { ...options, force: true }),
    },
  });
}

/** Without a service worker, a request for a file of an older release fails. */
function hasController(): boolean {
  const swContainer = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  return Boolean(swContainer?.controller);
}

async function clearStaleCaches(dropWasmCache: boolean): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.startsWith(PRECACHE_PREFIX) || (dropWasmCache && k === WASM_CACHE))
        .map((k) => caches.delete(k))
    );
  } catch {
    // best-effort
  }
}

async function unregisterServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined') return;
  // `navigator.serviceWorker` is typed as always-present but is genuinely
  // undefined in insecure contexts / unsupported browsers.
  const swContainer = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  if (!swContainer) return;
  try {
    const regs = await swContainer.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  } catch {
    // best-effort
  }
}

interface RecoverOptions {
  /**
   * Also drop the wasm cache. Only for a caller whose failure implicates the
   * wasm binary (see the module docstring).
   */
  readonly dropWasmCache?: boolean;
  /**
   * User-initiated recovery: skip the once-per-session guard and the
   * `navigator.onLine` check. A person clicking "reload" can't loop the way an
   * automatic retry can. Offline, it reloads and drops nothing, since only the
   * service worker can serve the app again.
   */
  readonly force?: boolean;
  readonly offerRetry?: boolean;
}

/**
 * Recovery ends by unregistering the service worker, so running it offline
 * would trade an in-app error for the browser's own network error page and
 * leave the user without the offline shell, with no fresher bundle reachable
 * to justify the trade. `navigator.onLine` is only trusted in this direction:
 * it reports true on a captive portal, but false only when the browser is
 * certain there is no network.
 */
export async function recoverStaleBundle(
  reason: string,
  options: RecoverOptions = {}
): Promise<boolean> {
  const { force = false, offerRetry = false } = options;
  const outcome =
    offerRetry && !force && Date.now() - lastNoServerAt < NO_SERVER_REUSE_MS
      ? 'noServer'
      : await joinOrRecover(reason, options);
  if (outcome !== 'noServer') return outcome === 'started';
  if (force || offerRetry) showRetryMessage(reason, options);
  return offerRetry;
}

async function joinOrRecover(reason: string, options: RecoverOptions): Promise<Outcome> {
  if (!options.force) {
    if (recoveryInFlight) return recoveryInFlight;
    if (guardHolds() || isOffline()) return 'declined';
  }
  const recovery = recover(reason, options);
  recoveryInFlight = recovery;
  const release = (): void => {
    if (recoveryInFlight === recovery) recoveryInFlight = null;
  };
  const outcome = await recovery;
  lastNoServerAt = outcome === 'noServer' ? Date.now() : -Infinity;
  if (outcome === 'started') setTimeout(release, RELOAD_GRACE_MS);
  else release();
  return outcome;
}

async function recover(
  reason: string,
  { dropWasmCache = false, force = false }: RecoverOptions
): Promise<Outcome> {
  const run = force ? (step: () => Promise<boolean>) => step() : whilePageStays;
  if (!(await run(saveEdits)) && !force) return 'declined';
  // Asked again, because the save can take seconds.
  const keepsFiles = isOffline();
  if (keepsFiles && !force) return 'declined';
  if (!keepsFiles && !(await run(serverAnswers))) return 'noServer';

  try {
    getPosthogInstance()?.capture('pwa_stale_recovery', {
      reason,
      forced: force,
      controlled: hasController(),
      from_version: __APP_VERSION__,
      from_sha: __GIT_SHA__,
    });
  } catch {
    // never let telemetry block recovery
  }

  if (!keepsFiles) {
    await clearStaleCaches(dropWasmCache);
    await unregisterServiceWorkers();
  }

  // The app was live until here, so an edit can have come in.
  if (force) await saveEditsOrAsk();
  else if (await run(saveEdits)) markRecovered();
  else return 'declined';
  window.location.reload();
  return 'started';
}

/** The Reload button of a message. */
export function reloadApp(
  reason: string,
  options: Pick<RecoverOptions, 'dropWasmCache'> = {}
): void {
  void recoverStaleBundle(reason, { ...options, force: true });
}

export function __resetForTests(): void {
  recoveryInFlight = null;
  lastNoServerAt = -Infinity;
  clearTimeout(leaveTimer);
  leaving = null;
}
