/**
 * Centralized storage key constants.
 *
 * This module centralizes commonly used localStorage / IndexedDB keys for reuse.
 * Some feature-specific keys may be defined closer to their usage, but using these
 * shared constants helps prevent typo-induced bugs from duplicated string literals.
 */

export const LAYOUT_KEY_PREFIX = 'gridfinity-layout-';
export const LEGACY_STORAGE_KEY = 'gridfinity-layout-v1';

// Library index
export const LIBRARY_STORAGE_KEY = 'gridfinity-library-v1';
export const ACTIVE_ID_STORAGE_KEY = 'gridfinity-library-active-id';

/** Names a session that the person ended here and the server has not confirmed. */
export const PENDING_SIGN_OUT_KEY = 'gflt-pending-sign-out';

/** Names the wipes of this device that a person chose and that are not done. */
export const PENDING_WIPE_KEY_PREFIX = 'gflt-pending-wipe:';

/**
 * Says that "Clear all data" ran without the databases that it empties. Not a
 * value of the wipe's own note, which older versions take for a wipe of the
 * designs too.
 */
export const PENDING_CLEAR_KEY = 'gflt-pending-clear';

/** Names the account that the synced items on this device belong to. */
export const LAST_SIGNED_IN_USER_KEY = 'gflt-last-signed-in-user';

/**
 * Replaces that note after an account deletion. A page works for the account in
 * the other key, so this one has its own. Both keys have the same length, so one
 * note can take the place of the other in a full storage.
 */
export const DELETED_ACCOUNT_KEY = 'gflt-deleted-synced-user';

export const MADE_WITHOUT_DATABASE_KEY = 'gridfinity-made-without-database';

export const UNMADE_DELETES_KEY = 'gflt-unmade-deletes';

export const RESTORED_DESIGNS_KEY = 'gflt-restored-designs';

/** Tells the other tabs that a wipe of this browser runs, or has ended. */
export const DATA_CLEAR_KEY = 'gridfinity-data-cleared';

export const LIBRARY_CHANNEL_NAME = 'gridfinity-library-sync';

export const SETTINGS_STORAGE_KEY = 'gridfinity-settings-v1';

// The layouts database. Defined here so a read-only reader outside the app
// can find it without importing the backend, which opens it with an upgrade.
export const LAYOUT_DB_NAME = 'gridfinity-db';
export const LAYOUTS_STORE = 'layouts';
export const LIBRARY_STORE = 'library';
export const LIBRARY_INDEX_KEY = 'index';
export const REMOVED_LAYOUTS_KEY = 'removed-layouts';

// Baseplate export byte cache (own IndexedDB database). Defined here so the
// full-data-clear path can delete it without importing the baseplate feature
// (core must not depend on features).
export const BASEPLATE_EXPORT_DB_NAME = 'gridfinity-baseplate-export-v1';

// The preview meshes of bins, for the same reason.
export const MESH_CACHE_DB_NAME = 'gridfinity-mesh-cache';

// The Ask AI chat history (own IndexedDB database), and the prefixes of the
// sessionStorage keys that hold the open chat of a tab, in the app and on
// /docs. Defined here for the same reason: the full-data-clear path removes them.
export const ASK_AI_HISTORY_DB_NAME = 'gridfinity-ask-ai-history-v1';
export const ASK_AI_SESSION_KEY_PREFIXES: readonly string[] = [
  'gridfinity:ask-ai',
  'gridfinity-docs:ask-ai',
];

// What a person typed or looked at, outside of any layout or design. Defined
// here because a wipe removes them: core must not depend on their features.
export const LABEL_LIST_STORAGE_KEY = 'gridfinity-labels-v1';
export const COMMUNITY_NAME_STORAGE_KEY = 'gridfinity-community-display-name-v1';
export const RECENTLY_VIEWED_STORAGE_KEY = 'gridfinity-community-recently-viewed-v1';
export const COMMUNITY_DIGEST_STORAGE_KEY = 'gridfinity-community-digest-v1';
export const COMMUNITY_MILESTONES_STORAGE_KEY = 'gridfinity-community-milestones-v1';
export const DEFAULT_PARAMS_STORAGE_KEY = 'gridfinity-designer-default-params-v1';
export const MAGNET_CLEARANCE_STORAGE_KEY = 'gridfinity-magnet-clearance-v1';
// The ids in it open the layouts that the person shared.
export const OWNED_SHARES_STORAGE_KEY = 'gridfinity-owned-share-revisions';

/** In sessionStorage: the last clear of the chats that this tab knew. */
export const SEEN_CHATS_CLEAR_KEY = 'gridfinity-seen-chats-clear';

/** Label data of an older version, which the next start would move to IndexedDB. */
export const LEGACY_LABEL_SIZES_KEY = 'gridfinity-ml-label-sizes-v1';

// Migration flags
export const MIGRATION_FLAG_KEY = 'gridfinity-indexeddb-migrated';
export const CLEANUP_FLAG_KEY = 'gridfinity-localstorage-cleaned';
