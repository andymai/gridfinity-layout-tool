/**
 * The OAuth callback always lands on `/`, so signing in from any standalone
 * route would drop the visitor into the layout planner on return — a like or
 * report started from /community, a supporter signing in from /supporters to
 * reach their own bin, or a maker who signs in to buy Ask AI credits. The
 * caller stashes the originating URL here before the redirect and the
 * boot-time return hook navigates back to it.
 *
 * Restricted to an allowlist of same-origin PATHS: never a full URL, so the
 * record cannot become an open redirect. Widening it means adding a route to
 * `isReturnablePath` or `isToolPath` and nothing else.
 */

const RETURN_PATH_KEY = 'gridfinity-community-return-path-v1';

// The OAuth round trip through a provider consent screen can take minutes,
// unlike the 30s reload window ephemeralState uses.
const MAX_AGE_MS = 10 * 60 * 1000;

interface StoredReturnPath {
  path: string;
  savedAt: number;
}

function isReturnablePath(path: string): boolean {
  if (path === '/supporters' || path === '/supporters/') return true;
  if (/^\/connect\?request=[A-Za-z0-9_-]{43}$/.test(path)) return true;
  return path === '/community' || path.startsWith('/community/') || path.startsWith('/community?');
}

const isToolPath = (path: string): boolean =>
  /^\/(?:designer|baseplate)\/?(?:\?[\w=&-]*)?$/.test(path);

function isStoredReturnPath(value: unknown): value is StoredReturnPath {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.path === 'string' &&
    (isReturnablePath(record.path) || isToolPath(record.path)) &&
    typeof record.savedAt === 'number' &&
    Number.isFinite(record.savedAt)
  );
}

/**
 * Companion slot for the gallery-tab surface, where there is no community URL
 * to return to: a like or report started from the detail overlay on `/`
 * stashes the open design's id here, and the boot-time return hook reopens
 * the gallery and that detail so the user can finish what they started
 * (a report in particular is deliberately never auto-submitted).
 */
const REOPEN_DESIGN_KEY = 'gridfinity-community-reopen-design-v1';

interface StoredReopenDesign {
  designId: string;
  savedAt: number;
}

function isStoredReopenDesign(value: unknown): value is StoredReopenDesign {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.designId === 'string' &&
    record.designId.length > 0 &&
    record.designId.length <= 64 &&
    typeof record.savedAt === 'number' &&
    Number.isFinite(record.savedAt)
  );
}

export function saveCommunityReopenDesign(designId: string): void {
  try {
    const record: StoredReopenDesign = { designId, savedAt: Date.now() };
    sessionStorage.setItem(REOPEN_DESIGN_KEY, JSON.stringify(record));
  } catch {
    // Private browsing or quota: the visitor reopens the design manually.
  }
}

/**
 * One-shot: the key is removed before validation so a malformed or stale
 * record can never replay on a later boot.
 */
export function loadCommunityReopenDesign(): string | null {
  try {
    const stored = sessionStorage.getItem(REOPEN_DESIGN_KEY);
    if (stored === null) return null;
    sessionStorage.removeItem(REOPEN_DESIGN_KEY);
    const parsed: unknown = JSON.parse(stored);
    if (!isStoredReopenDesign(parsed)) return null;
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) return null;
    return parsed.designId;
  } catch {
    try {
      sessionStorage.removeItem(REOPEN_DESIGN_KEY);
    } catch {
      // best-effort
    }
    return null;
  }
}

/** No-op for anything off the allowlist (e.g. the in-app gallery tab on `/`). */
export function saveAuthReturnPath(path: string): void {
  if (isReturnablePath(path)) savePath(path);
}

/** For a sign-in from beside the work. The gallery on a tool has its own way back, so it does not use this. */
export function saveToolReturnPath(path: string): void {
  if (isToolPath(path)) savePath(path);
}

function savePath(path: string): void {
  try {
    const record: StoredReturnPath = { path, savedAt: Date.now() };
    sessionStorage.setItem(RETURN_PATH_KEY, JSON.stringify(record));
  } catch {
    // Private browsing or quota: the visitor navigates back manually.
  }
}

/**
 * One-shot: the key is removed before validation so a malformed or stale
 * record can never replay on a later boot.
 */
export function loadAuthReturnPath(): string | null {
  try {
    const stored = sessionStorage.getItem(RETURN_PATH_KEY);
    if (stored === null) return null;
    sessionStorage.removeItem(RETURN_PATH_KEY);
    const parsed: unknown = JSON.parse(stored);
    if (!isStoredReturnPath(parsed)) return null;
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) return null;
    return parsed.path;
  } catch {
    try {
      sessionStorage.removeItem(RETURN_PATH_KEY);
    } catch {
      // best-effort
    }
    return null;
  }
}

/** The saved design that the designer has open, by its address. The server takes no other value. */
export function openDesignId(tool: string): string | undefined {
  const id = tool === 'designer' ? new URLSearchParams(window.location.search).get('id') : null;
  return id !== null && /^[\w-]{1,64}$/.test(id) ? id : undefined;
}
