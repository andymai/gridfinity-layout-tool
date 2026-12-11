import type { Result, StoredDesign, StoredLayout } from '../agent/index.js';
import type { KeptVersion } from './versionStore.js';

export type SaveRefusal =
  | 'unavailable'
  | 'rate'
  | 'invalid'
  | 'quota'
  | 'gone'
  | 'changed'
  /** The caller's edit or a rule of the app refused the change. The message gives the reason. */
  | 'refused';

export interface Saved {
  readonly id: string;
  readonly modifiedAt: number;
}
export interface SaveError {
  readonly reason: SaveRefusal;
  readonly message: string;
  /** For a restore that the item itself refuses: the item is as the version has it, or the settings of the bin design moved on. */
  readonly detail?: 'same' | 'settings';
}
export type SaveResult = Result<Saved, SaveError>;

/** What the caller makes of the stored item: the item to store in its place. */
export interface Edited<R> {
  readonly payload: unknown;
  /** The name of the item, for the copy that the server keeps first. */
  readonly name: string;
  /** What the caller wants back when the write happened. */
  readonly report: R;
  /** For a payload that comes from another envelope: the schema version of that envelope. */
  readonly schemaVersion?: number;
  /** What the assistant said the change does, for the copy. */
  readonly note?: string;
}
export interface Restored {
  readonly kind: KeptVersion['kind'];
  readonly name: string;
  readonly from: KeptVersion;
}
export interface Replaced<R> extends Saved {
  /** The copy of the item from before the write. */
  readonly versionId: string;
  readonly report: R;
}
export type ReplaceResult<R> = Result<Replaced<R>, SaveError>;
/** A restore that brings a deleted item back has no item to keep a copy of first. */
export type RestoreResult = Result<
  Saved & { readonly versionId?: string; readonly report: Restored },
  SaveError
>;

/**
 * The writes to one account. A save makes a new item, so it meets no item that
 * a device edits. A replace is one more writer in the last-write-wins sync: it
 * reads the stored item, lets the caller change it, keeps a copy, and writes
 * only while the stored item is still the one that it read.
 */
export interface AccountStore {
  addLayout(userId: string, layout: unknown): Promise<SaveResult>;
  addDesign(userId: string, design: { name: string; params: unknown }): Promise<SaveResult>;
  /** A new item of the cutout library, at its top level. */
  addCutoutItem(userId: string, item: { name: string; content: unknown }): Promise<SaveResult>;
  /** `by` is the name of the assistant that makes the write. */
  replaceLayout<R>(
    userId: string,
    id: string,
    by: string,
    edit: (stored: StoredLayout) => Result<Edited<R>, string>
  ): Promise<ReplaceResult<R>>;
  /** Deletes a layout as a device does, and keeps a copy of it first. */
  deleteLayout(userId: string, id: string, by: string): Promise<ReplaceResult<{ name: string }>>;
  replaceDesign<R>(
    userId: string,
    id: string,
    by: string,
    edit: (stored: StoredDesign) => Result<Edited<R>, string>
  ): Promise<ReplaceResult<R>>;
  /** Newest first. Null when the store cannot answer. */
  keptVersions(userId: string): Promise<KeptVersion[] | null>;
  /**
   * Writes the item of a kept version over the item as it is now, which becomes
   * a version first. A deleted item comes back as a new item, with no version.
   */
  restoreVersion(userId: string, versionId: string, by: string): Promise<RestoreResult>;
}
