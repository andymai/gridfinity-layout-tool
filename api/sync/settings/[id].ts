import {
  SETTINGS_IDS,
  settingsSyncEnabled,
  validatePrintSettings,
  type StoredPrintSettings,
} from '../../_lib/settingsSyncValidation.js';
import { createSyncResourceHandler, type SyncResourceConfig } from '../_lib/resourceHandler.js';

export const SCHEMA_VERSION = 1 as const;

/** The PUT body / GET envelope key for this resource; mirrors `PAYLOAD_KEY.settings` in src/core/sync/payloadKey.ts. */
export const PAYLOAD_KEY = 'settings' as const;

interface SettingsEnvelope {
  settings: StoredPrintSettings;
  modifiedAt: number;
  schemaVersion: typeof SCHEMA_VERSION;
}

/**
 * GET    /api/sync/settings/print
 * PUT    /api/sync/settings/print  — body { settings: { printSettings?, splitMode?, defaultPrintBedSize?, defaultPrintBedDepth? }, modifiedAt }
 * DELETE /api/sync/settings/print
 *
 * The settings that follow an account. Off, with a 503, unless
 * SETTINGS_SYNC_ENABLED is `true`.
 */
export const resource: SyncResourceConfig<SettingsEnvelope> = {
  kind: 'settings',
  payloadKey: PAYLOAD_KEY,
  isValidId: (id) => SETTINGS_IDS.some((known) => known === id),
  invalidIdError: 'Unknown settings group',
  deletedError: 'These settings were cleared on another device',
  enabled: settingsSyncEnabled,
  buildPut: (payload, modifiedAt) => {
    const settings = validatePrintSettings(payload);
    if (!settings.ok) return settings;
    return {
      ok: true,
      envelope: { settings: settings.stored, modifiedAt, schemaVersion: SCHEMA_VERSION },
      sizeBytes: settings.sizeBytes,
      tiebreakerCandidate: settings.stored,
    };
  },
  storedComparable: (stored) => stored.settings,
};

export default createSyncResourceHandler(resource);
