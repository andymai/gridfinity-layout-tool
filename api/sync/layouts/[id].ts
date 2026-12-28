import { isValidShareId } from '../../_lib/shared.js';
import { isValidationError, validateShareLayout } from '../../_lib/validation.js';
import { createSyncResourceHandler, type SyncResourceConfig } from '../_lib/resourceHandler.js';

/**
 * A field the server kept only from version N on is unknown, not cleared, in an
 * envelope below N: version 2 added the measured drawer and plate settings,
 * version 3 the per-bin drawer-fit fields, version 4 bin items, version 5 the
 * per-bin slant. A write keeps
 * the version its client
 * declares, since an older tab still sends layouts that lost those fields and
 * stamping them current would read as clears elsewhere.
 */
export const SCHEMA_VERSION = 5 as const;

type LayoutSchemaVersion = 1 | 2 | 3 | 4 | typeof SCHEMA_VERSION;

function declaredSchemaVersion(value: unknown): LayoutSchemaVersion {
  return value === 2 || value === 3 || value === 4 || value === SCHEMA_VERSION ? value : 1;
}

/** The PUT body / GET envelope key for this resource; mirrors `PAYLOAD_KEY.layouts` in src/core/sync/payloadKey.ts. */
export const PAYLOAD_KEY = 'layout' as const;

interface LayoutEnvelope {
  layout: unknown;
  modifiedAt: number;
  schemaVersion: LayoutSchemaVersion;
}

/**
 * GET    /api/sync/layouts/{id}   — fetch envelope (200 / 404 / 410)
 * PUT    /api/sync/layouts/{id}   — body { layout, modifiedAt }; LWW
 *                                    409 if remote is newer; 410 if a
 *                                    stale resurrect would clobber a
 *                                    tombstone newer than the edit.
 * DELETE /api/sync/layouts/{id}   — tombstone + blob delete (204)
 */
export const resource: SyncResourceConfig<LayoutEnvelope> = {
  kind: 'layouts',
  payloadKey: PAYLOAD_KEY,
  // Layouts the client may sync share three id formats with the existing
  // share feature (UUID, base36 timestamp, 12-char alphanumeric); we accept
  // the same shapes here so layouts can be round-tripped between local
  // storage and the cloud without renaming.
  isValidId: isValidShareId,
  invalidIdError: 'Invalid layout id',
  deletedError: 'Layout was deleted on another device. Save again to restore.',
  buildPut: (layout, modifiedAt, _id, body) => {
    // Two byte counts intentionally: `preValidationBytes` is what the
    // validator's 500 KB size cap sees — purely a CPU guard against huge
    // inputs. `sizeBytes` is what we actually store after sanitization, and
    // it's what the quota check and index entry track. Without the split,
    // users get charged for bytes the validator stripped and the index
    // drifts from what the blob holds.
    const preValidationBytes = Buffer.byteLength(JSON.stringify({ layout }), 'utf8');
    const validation = validateShareLayout(layout, preValidationBytes, Infinity);
    if (isValidationError(validation)) {
      return {
        ok: false,
        status: 400,
        error: validation.error.message,
        reason: validation.error.code,
        code: validation.error.code,
        field: validation.error.field,
      };
    }
    const sizeBytes = Buffer.byteLength(JSON.stringify({ layout: validation.layout }), 'utf8');
    return {
      ok: true,
      envelope: {
        layout: validation.layout,
        modifiedAt,
        schemaVersion: declaredSchemaVersion(body.schemaVersion),
      },
      sizeBytes,
      tiebreakerCandidate: validation.layout,
    };
  },
  storedComparable: (stored) => stored.layout,
};

export default createSyncResourceHandler(resource);
