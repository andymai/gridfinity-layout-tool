import type { SyncKind } from './adapters/types';

/** Mirrors `SCHEMA_VERSION` in api/sync/layouts/[id].ts; declared on every layout PUT. */
export const LAYOUT_SCHEMA_VERSION = 5;

/** Mirrors `SCHEMA_VERSION` in api/sync/folders/[id].ts; declared on every folder PUT. */
export const FOLDER_SCHEMA_VERSION = 2;

/** Mirrors `SCHEMA_VERSION` in api/sync/designs/[id].ts; declared on every design PUT. */
export const DESIGN_SCHEMA_VERSION = 2;

/**
 * A PUT refused for naming things the account has not put on the server, which
 * the response lists as `missing`. Mirrors `MESH_MISSING_STATUS` in
 * api/_lib/shared.ts.
 */
export const MISSING_DEPENDENCY_STATUS = 424;

/** Mirrors `SYNC_ACCOUNT_HEADER` in api/_lib/shared.ts. */
export const SYNC_ACCOUNT_HEADER = 'X-Sync-Account';

/** The `code` of a 409 to a write made for another account. Mirrors `ErrorCode.ACCOUNT_MISMATCH` in api/_lib/shared.ts. */
export const ACCOUNT_MISMATCH_CODE = 'ACCOUNT_MISMATCH';

/**
 * The key each kind's payload travels under, in both directions: the `PUT` body
 * a client sends and the envelope field the server returns.
 *
 * Its own module because four call sites need it (the engine's push, the
 * beacon flush, the poller's pull, and the claim merge) and only one of them
 * owns the engine. Every one of those previously derived the key from a chain
 * of ternaries whose fallback arm was `design`, so a kind added after
 * `baseplates` was silently sent and read under the wrong name.
 */
export const PAYLOAD_KEY: Record<
  SyncKind,
  | 'layout'
  | 'design'
  | 'baseplate'
  | 'designVersion'
  | 'folder'
  | 'cutoutItem'
  | 'cutoutFolder'
  | 'settings'
> = {
  layouts: 'layout',
  designs: 'design',
  baseplates: 'baseplate',
  designVersions: 'designVersion',
  folders: 'folder',
  cutoutItems: 'cutoutItem',
  cutoutFolders: 'cutoutFolder',
  settings: 'settings',
};

export function syncPutBody(
  kind: SyncKind,
  payload: unknown,
  modifiedAt: number
): Record<string, unknown> {
  return {
    [PAYLOAD_KEY[kind]]: payload,
    modifiedAt,
    ...(kind === 'layouts' ? { schemaVersion: LAYOUT_SCHEMA_VERSION } : {}),
    ...(kind === 'folders' ? { schemaVersion: FOLDER_SCHEMA_VERSION } : {}),
    ...(kind === 'designs' ? { schemaVersion: DESIGN_SCHEMA_VERSION } : {}),
  };
}
