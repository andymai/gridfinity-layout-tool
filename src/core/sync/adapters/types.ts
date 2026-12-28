/**
 * Storage adapters that the sync engine talks to.
 *
 * The engine never imports `LayoutManager` or `DesignerStorage` directly —
 * it depends only on these interfaces. Concrete implementations:
 *   - `LayoutAdapter`  — wraps `src/core/storage/LayoutManager` (lives in
 *                        `core/`, no boundary issue).
 *   - `DesignAdapter`  — wraps `src/features/bin-designer/storage/...`
 *                        (lives in `features/`, registered with the
 *                        engine at app-shell boot).
 *
 * This abstraction is what lets `core/` host the sync engine without
 * importing the bin-designer feature, satisfying the project's module
 * boundary rule (`src/core/` cannot import `src/features/`).
 */

import type { FolderKind, Layout } from '@/core/types';
import type { CommunityDesignLineage } from '@/shared/types/community';
import type { SyncedSettings } from '@/core/store/syncedSettings';

/**
 * Common shape every synced item presents to the engine, regardless of
 * whether it's a Layout or a BinDesigner design.
 *
 * `modifiedAt` is always **ms since epoch** here. Adapters whose local
 * source-of-truth uses a different representation (e.g. ISO strings)
 * normalize at the adapter boundary so the engine doesn't have to care.
 */
export interface SyncableItem<T = unknown> {
  id: string;
  payload: T;
  modifiedAt: number;
  schemaVersion?: number;
}

/**
 * Event emitted by an adapter when local storage mutates. The engine
 * listens to these to decide what to enqueue in the outbox.
 *
 * `kind: 'put' | 'delete'`:
 *   - `put`    — created or updated locally; engine should push
 *   - `delete` — removed locally; engine should send DELETE
 *
 * For `put`, `modifiedAt` is the new local mtime. For `delete`, it's
 * the time the deletion happened (used as the tombstone's `deletedAt`
 * on the server).
 */
export interface AdapterChange {
  kind: 'put' | 'delete';
  id: string;
  modifiedAt: number;
}

export type AdapterChangeListener = (change: AdapterChange) => void;

/**
 * What a push sends, settled at push time. `skip` drops the entry, as a `get`
 * that finds nothing does. `defer` keeps it queued under the failure backoff:
 * the payload names something that could not be put on the server yet.
 * `throttle` waits out a server that is rate limiting, as a 429 on the push
 * itself does, without spending an attempt (`retryAfterMs` null when the
 * server gave no delay).
 */
export type PushPlan<T> =
  | { readonly status: 'send'; readonly item: SyncableItem<T> }
  | { readonly status: 'skip' }
  | { readonly status: 'defer'; readonly reason: string }
  | { readonly status: 'throttle'; readonly retryAfterMs: number | null };

/**
 * Generic storage adapter contract. Implementations expose a small CRUD
 * surface plus a `subscribe` method the engine uses to observe local
 * mutations.
 */
export interface SyncAdapter<T = unknown> {
  /**
   * Read every live item. Rejects when storage cannot be read: an empty list
   * would say that this device has none.
   */
  list(): Promise<SyncableItem<T>[]>;

  /** Read one item by id. Returns `null` if absent. */
  get(id: string): Promise<SyncableItem<T> | null>;

  /**
   * Whether the app made `item` by itself and nobody has changed it since. A
   * sign-in does not upload such an item into an account that has others.
   */
  isUntouched?(item: SyncableItem<T>): boolean;

  holdsSame?(id: string, payload: unknown, schemaVersion: number): Promise<boolean>;

  copyTo?(
    id: string,
    newId: string,
    isOfAccount: (kind: 'designs' | 'designVersions', id: string) => boolean
  ): Promise<{ readonly from: number; readonly to: number } | null>;

  /** Settle what a push of `id` sends. Without it a push sends `get(id)`. */
  preparePush?(id: string): Promise<PushPlan<T>>;

  /**
   * The server refused a push for naming `missing`, which this account has not
   * put on the server. The push is deferred, and the next `preparePush` must
   * put them there first.
   */
  onMissing?(missing: readonly string[]): void;

  /**
   * Apply a remote change locally without firing the change listener
   * (the engine's own subscriber would otherwise echo the write back to
   * the cloud). Implementations must use a per-item flag or similar
   * suppression mechanism.
   *
   * A save can land after the caller compared the two copies. The layout,
   * design and baseplate adapters compare them again as they write: when this
   * device's copy is newer by then, they write nothing and call `onKeptLocal`
   * before they settle.
   */
  applyRemote(item: SyncableItem<T>, onKeptLocal?: () => void): Promise<void>;

  /**
   * Remove an item locally without firing the change listener. Used by
   * the poller when it sees a remote tombstone newer than the local item.
   *
   * @param deletedAt - When the other device deleted it. The layout adapter keeps
   *   a layout that was saved at that time or later. Without it, the item goes.
   */
  applyRemoteDelete(id: string, deletedAt?: number): Promise<void>;

  /**
   * Removes every item of this kind from this device, for a wipe. It also removes
   * the ones that `list` leaves out, and rejects when one could stay. Without it,
   * a wipe deletes what `list` returns.
   */
  wipe?(): Promise<void>;

  /** After a wipe, removes the stored files that no item on this device names. */
  removeUnusedFiles?(): Promise<void>;

  /**
   * Subscribe to local change events. Returns an unsubscribe function.
   * The engine installs exactly one listener per adapter at startup.
   */
  subscribe(listener: AdapterChangeListener): () => void;
}

/**
 * Designs sync as `{ name, params }` so the user-visible name survives
 * the cloud round-trip — mirroring how `Layout` already carries its
 * name as a top-level payload field. `params` is `unknown` here because
 * `BinParams` lives in `features/bin-designer/` and `core/` cannot
 * import it; the concrete `DesignAdapter` impl re-narrows it.
 */
export interface DesignSyncPayload {
  name: string;
  /** Bin params; absent for non-bin kinds, which carry `structure` instead. */
  params?: unknown;
  /**
   * Item kind for non-bin designs. Absent means bin (every payload written
   * before kinds synced). `envelope`/`structure` are `unknown` for the same
   * layering reason as `params`.
   */
  kind?: string;
  envelope?: unknown;
  structure?: unknown;
  /**
   * Organization tags. Like `name`, these ride alongside `params` (not
   * inside it) so they survive the cloud round-trip; the server stores them
   * as a sibling field in the design envelope.
   */
  tags?: readonly string[];
  /**
   * Community publish id (`CommunityDesign.id`). `null` means explicitly
   * unpublished; absent means the payload predates the field.
   */
  publishedId?: string | null;
  /** Remix lineage snapshot, mirrors `CommunityDesignLineage`. */
  lineage?: CommunityDesignLineage | null;
  /**
   * Local branch lineage: the design this one was branched from, and the
   * version that seeded it. Distinct from {@link lineage}, which describes a
   * community remix by another author. Rides alongside `params` so the family
   * survives the cloud round-trip.
   */
  parentDesignId?: string;
  parentVersionId?: string;
  parentVersionName?: string;
  /**
   * Live variant link and the values the variant claims. Unlike
   * `parentDesignId`, this one has consequences on the receiving device: saving
   * the parent there rewrites this design's params.
   */
  variantOf?: string;
  overrides?: unknown;
}

/**
 * Baseplate designs sync as `{ name, params }`, mirroring `DesignSyncPayload`
 * minus tags — baseplates carry no organization tags. `params` is `unknown`
 * because `StoredBaseplateParams` narrowing happens in the concrete
 * `BaseplateAdapter` impl (which lives in `features/baseplate/`).
 */
export interface BaseplatePayload {
  name: string;
  params: unknown;
}

/**
 * A named version of a design. `content` travels UNCOMPRESSED so the server can
 * run the same designer validator it runs on a design; the local store keeps it
 * LZ-compressed and the adapter converts at this boundary.
 *
 * There is deliberately no `thumbnail`: it is a rendered PNG data URL that would
 * consume most of the payload budget, and it regenerates locally from `content`.
 */
export interface DesignVersionPayload {
  designId: string;
  name: string;
  /** `{ name, params }` for bins, `{ name, kind, envelope, structure }` otherwise. */
  content: unknown;
  createdAt: string;
  origin: string;
  pinned?: boolean;
}

/**
 * A folder in the layout library. Membership is not here: each layout carries
 * its own `folderId` on the wire, so moving a layout re-pushes the layout and
 * two devices filing different layouts into one folder never collide on it.
 */
export interface LayoutFolderPayload {
  name: string;
  parentId: string | null;
  color?: string;
  kind?: FolderKind;
  createdAt: number;
}

/**
 * A cutout library item. `content` is `{ params: { cutouts, cutoutGroupNames?,
 * meshAssets? } }`, typed `unknown` because its types live in the bin designer.
 * `modifiedAt` is the item's `updatedAt`.
 */
export interface CutoutLibraryItemPayload {
  name: string;
  folderId: string | null;
  createdAt: string;
  content: unknown;
}

/** A folder in the cutout library, apart from the layout library's folders. */
export interface CutoutLibraryFolderPayload {
  name: string;
  parentId: string | null;
  createdAt: string;
}

export type LayoutAdapter = SyncAdapter<Layout>;
export type DesignAdapter = SyncAdapter<DesignSyncPayload>;
export type BaseplateAdapter = SyncAdapter<BaseplatePayload>;
export type DesignVersionAdapter = SyncAdapter<DesignVersionPayload>;
export type FolderAdapter = SyncAdapter<LayoutFolderPayload>;
export type CutoutItemAdapter = SyncAdapter<CutoutLibraryItemPayload>;
export type CutoutFolderAdapter = SyncAdapter<CutoutLibraryFolderPayload>;
/** The settings that follow an account, as one item per group; see `syncedSettings.ts`. */
export type SettingsAdapter = SyncAdapter<SyncedSettings>;

/**
 * All adapters bundled together — what the engine takes at start time.
 * The shape lets the engine treat them uniformly while keeping the
 * `kind` distinction visible in logs and the outbox.
 *
 * `SyncKind` is plural to match
 * server endpoints (`/api/sync/{kind}/[id]`) and Redis index keys
 * (`users:{uid}:index:{kind}`). The outbox uses the same plural form so
 * there's no kind-translation shim anywhere in the stack.
 */
export interface SyncAdapters {
  layouts: LayoutAdapter;
  designs: DesignAdapter;
  baseplates: BaseplateAdapter;
  designVersions: DesignVersionAdapter;
  folders: FolderAdapter;
  /** Served behind a kill switch; see `servedKinds.ts`. */
  cutoutItems: CutoutItemAdapter;
  cutoutFolders: CutoutFolderAdapter;
  settings: SettingsAdapter;
}

export type SyncKind = keyof SyncAdapters;
