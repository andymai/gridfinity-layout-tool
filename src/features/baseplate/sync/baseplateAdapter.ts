import { isOk } from '@/core/result';
import type {
  AdapterChange,
  AdapterChangeListener,
  BaseplateAdapter,
  BaseplatePayload,
  SyncableItem,
} from '@/core/sync/adapters/types';
import type { StoredBaseplateParams } from '@/core/types';
import { baseplateDesignId } from '@/core/types';
import {
  clearDesigns,
  deleteDesign,
  listDesigns,
  loadDesign,
  savePulledDesign,
  setActiveDesignId,
} from '@/features/baseplate/storage/BaseplateStorage';
import {
  rebuildRegistry,
  upsertRegistryEntry,
  removeRegistryEntry,
} from '@/features/baseplate/store/baseplateRegistry';
import { readableOrNull, syncPersistError } from '@/core/sync/adapters/persistError';
import { subscribe as subscribeBaseplateEvents } from './baseplateEvents';

// Lives in features/ because StoredBaseplateParams is feature-adjacent and
// this bridges BaseplateStorage to the engine; registered at app-shell boot.
//
// SavedBaseplateDesign stores `updatedAt` as ISO; the cloud envelope is ms.
// We normalize at this boundary so the engine never sees ISO strings.

// Held across the full `saveDesign`/`deleteDesign` await chain because
// the `emit()` that needs suppression fires past internal await boundaries;
// a microtask cleanup would release too early.
const suppressed = new Set<string>();

function toMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/** A params blob must be a plain object; arrays read back as corrupt. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Validate a remote params blob against the always-present v1 fields of
 * StoredBaseplateParams before trusting it. Mirrors the required-field posture
 * of `api/_lib/baseplateValidation.ts` (server code can't be imported across the
 * module boundary); numeric ranges stay a server concern. A malformed object —
 * missing or mistyped required field, or an array — is rejected so a corrupt
 * remote record is dropped rather than persisted.
 */
function isStoredBaseplateParams(value: unknown): value is StoredBaseplateParams {
  if (!isPlainObject(value)) return false;
  if (typeof value.magnetHoles !== 'boolean') return false;
  return (
    isFiniteNumber(value.magnetDiameter) &&
    isFiniteNumber(value.magnetDepth) &&
    isFiniteNumber(value.paddingLeft) &&
    isFiniteNumber(value.paddingRight) &&
    isFiniteNumber(value.paddingFront) &&
    isFiniteNumber(value.paddingBack)
  );
}

/**
 * Accept either the `{ name, params }` wrapper or a bare params shape so a
 * legacy cloud blob still applies cleanly. Returns `null` for a malformed
 * payload (non-object, array, or params missing the required v1 fields) so the
 * caller can drop it rather than persist a record that reads back corrupt and
 * vanishes.
 */
function unwrap(payload: unknown): { name?: string; params: StoredBaseplateParams } | null {
  if (payload !== null && typeof payload === 'object' && 'params' in payload) {
    const { name, params } = payload as { name?: unknown; params: unknown };
    if (isStoredBaseplateParams(params)) {
      // Empty/whitespace-only remote names become `undefined` so the
      // fallback chain kicks in.
      const trimmed = typeof name === 'string' ? name.trim() : '';
      return {
        name: trimmed === '' ? undefined : trimmed,
        params,
      };
    }
    return null;
  }
  return isStoredBaseplateParams(payload) ? { params: payload } : null;
}

export const baseplateAdapter: BaseplateAdapter = {
  async list(): Promise<SyncableItem<BaseplatePayload>[]> {
    const result = await listDesigns();
    if (!isOk(result)) throw syncPersistError('listDesigns', 'every baseplate', result.error);
    return result.value.map((d) => ({
      id: d.id,
      payload: { name: d.name, params: d.params },
      modifiedAt: toMs(d.updatedAt),
    }));
  },

  async get(id: string): Promise<SyncableItem<BaseplatePayload> | null> {
    const d = readableOrNull('loadDesign', id, await loadDesign(baseplateDesignId(id)));
    if (!d) return null;
    return {
      id: d.id,
      payload: { name: d.name, params: d.params },
      modifiedAt: toMs(d.updatedAt),
    };
  },

  async applyRemote(item: SyncableItem<BaseplatePayload>, onKeptLocal?: () => void): Promise<void> {
    const id = baseplateDesignId(item.id);
    const unwrapped = unwrap(item.payload);
    if (unwrapped === null) return;
    try {
      const result = await savePulledDesign(id, (base) => {
        if (base && toMs(base.updatedAt) > item.modifiedAt) {
          onKeptLocal?.();
          return null;
        }
        // Not earlier: a save that lands ahead of this turn is no echo, and it
        // must still be queued.
        suppressed.add(item.id);
        const { name: remoteName, params } = unwrapped;
        // LWW: an older remote has returned above, so a remote rename must win.
        // Local name is only a fallback for legacy payloads with no name; the
        // literal covers a legacy fresh-device pull.
        const name = remoteName ?? base?.name ?? 'Synced baseplate';
        return {
          id,
          name,
          params,
          thumbnail: base?.thumbnail ?? null,
          remoteModifiedAt: item.modifiedAt,
        };
      });
      if (!isOk(result)) {
        throw syncPersistError('saveDesign', item.id, result.error);
      }
      if (result.value === null) return;
      // Keep the selector's registry in step with the write we just made to
      // IndexedDB. Done here (not in the shared sync-boot component) so the
      // engine's per-id apply sequencing rules out a delete-after-put race.
      // Registry writes don't emit baseplateEvents, so there's no sync loop.
      const saved = result.value;
      upsertRegistryEntry({ id: saved.id, name: saved.name, updatedAt: saved.updatedAt });
    } finally {
      suppressed.delete(item.id);
    }
  },

  async wipe(): Promise<void> {
    await clearDesigns();
    setActiveDesignId(null);
    const emptied = rebuildRegistry([]);
    if (!isOk(emptied)) throw syncPersistError('rebuildRegistry', 'a wipe', emptied.error);
  },

  async applyRemoteDelete(id: string): Promise<void> {
    suppressed.add(id);
    try {
      const result = await deleteDesign(baseplateDesignId(id));
      if (!isOk(result) && result.error.code !== 'STORAGE_NOT_FOUND') {
        throw syncPersistError('deleteDesign', id, result.error);
      }
      removeRegistryEntry(baseplateDesignId(id));
    } finally {
      suppressed.delete(id);
    }
  },

  subscribe(listener: AdapterChangeListener): () => void {
    return subscribeBaseplateEvents((event) => {
      if (suppressed.has(event.id)) return;
      const change: AdapterChange =
        event.type === 'put'
          ? { kind: 'put', id: event.id, modifiedAt: toMs(event.updatedAt) }
          : { kind: 'delete', id: event.id, modifiedAt: toMs(event.deletedAt) };
      listener(change);
    });
  },
};
