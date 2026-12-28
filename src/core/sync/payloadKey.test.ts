/**
 * Cross-boundary equality tests: `api/` cannot import from `src/`, so
 * `PAYLOAD_KEY` here and the `PAYLOAD_KEY` each `api/sync/{kind}/[id].ts`
 * exports only stay in lockstep via these tests.
 */
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_MISMATCH_CODE,
  DESIGN_SCHEMA_VERSION,
  FOLDER_SCHEMA_VERSION,
  LAYOUT_SCHEMA_VERSION,
  MISSING_DEPENDENCY_STATUS,
  PAYLOAD_KEY,
  SYNC_ACCOUNT_HEADER,
  syncPutBody,
} from './payloadKey';
import { GATED_KINDS, UNGATED_PULL_ORDER } from './servedKinds';
import type { SyncKind } from './adapters/types';

import {
  PAYLOAD_KEY as API_LAYOUTS_PAYLOAD_KEY,
  SCHEMA_VERSION as API_LAYOUTS_SCHEMA_VERSION,
} from '../../../api/sync/layouts/[id].js';
import {
  PAYLOAD_KEY as API_DESIGNS_PAYLOAD_KEY,
  SCHEMA_VERSION as API_DESIGNS_SCHEMA_VERSION,
} from '../../../api/sync/designs/[id].js';
import { PAYLOAD_KEY as API_BASEPLATES_PAYLOAD_KEY } from '../../../api/sync/baseplates/[id].js';
import { PAYLOAD_KEY as API_DESIGN_VERSIONS_PAYLOAD_KEY } from '../../../api/sync/designVersions/[id].js';
import {
  FOLDER_KINDS as API_FOLDER_KINDS,
  PAYLOAD_KEY as API_FOLDERS_PAYLOAD_KEY,
  SCHEMA_VERSION as API_FOLDERS_SCHEMA_VERSION,
} from '../../../api/sync/folders/[id].js';
import { PAYLOAD_KEY as API_CUTOUT_ITEMS_PAYLOAD_KEY } from '../../../api/sync/cutoutItems/[id].js';
import { PAYLOAD_KEY as API_CUTOUT_FOLDERS_PAYLOAD_KEY } from '../../../api/sync/cutoutFolders/[id].js';
import { PAYLOAD_KEY as API_SETTINGS_PAYLOAD_KEY } from '../../../api/sync/settings/[id].js';
import { FOLDER_KINDS } from '@/core/types';
import { SYNC_ITEM_KINDS } from '../../../api/_lib/redisKeys.js';
import {
  ErrorCode,
  MESH_MISSING_STATUS,
  SYNC_ACCOUNT_HEADER as API_SYNC_ACCOUNT_HEADER,
} from '../../../api/_lib/shared.js';

const API_PAYLOAD_KEY: Record<SyncKind, string> = {
  layouts: API_LAYOUTS_PAYLOAD_KEY,
  designs: API_DESIGNS_PAYLOAD_KEY,
  baseplates: API_BASEPLATES_PAYLOAD_KEY,
  designVersions: API_DESIGN_VERSIONS_PAYLOAD_KEY,
  folders: API_FOLDERS_PAYLOAD_KEY,
  cutoutItems: API_CUTOUT_ITEMS_PAYLOAD_KEY,
  cutoutFolders: API_CUTOUT_FOLDERS_PAYLOAD_KEY,
  settings: API_SETTINGS_PAYLOAD_KEY,
};

describe('PAYLOAD_KEY', () => {
  it('has the kinds that the server syncs', () => {
    expect(Object.keys(PAYLOAD_KEY).sort()).toEqual([...SYNC_ITEM_KINDS].sort());
  });

  it('has the kinds that a pull goes through', () => {
    expect([...UNGATED_PULL_ORDER, ...GATED_KINDS].sort()).toEqual([...SYNC_ITEM_KINDS].sort());
  });

  it.each(SYNC_ITEM_KINDS)("matches the %s endpoint's exported PAYLOAD_KEY", (kind) => {
    expect(PAYLOAD_KEY[kind]).toBe(API_PAYLOAD_KEY[kind]);
  });

  it('assigns a distinct payload key per kind (no fallback collisions)', () => {
    const values = Object.values(PAYLOAD_KEY);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe('syncPutBody', () => {
  it('declares the layout schema the server stamps', () => {
    expect(LAYOUT_SCHEMA_VERSION).toBe(API_LAYOUTS_SCHEMA_VERSION);
  });

  it('declares the layout payload schema', () => {
    expect(syncPutBody('layouts', { v: 1 }, 1000)).toEqual({
      layout: { v: 1 },
      modifiedAt: 1000,
      schemaVersion: LAYOUT_SCHEMA_VERSION,
    });
  });

  it('declares the folder schema the server stamps, and the kinds it keeps', () => {
    expect(FOLDER_SCHEMA_VERSION).toBe(API_FOLDERS_SCHEMA_VERSION);
    expect([...FOLDER_KINDS]).toEqual([...API_FOLDER_KINDS]);
    expect(syncPutBody('folders', { name: 'A' }, 1000)).toEqual({
      folder: { name: 'A' },
      modifiedAt: 1000,
      schemaVersion: FOLDER_SCHEMA_VERSION,
    });
  });

  it('declares the design schema the server stamps', () => {
    expect(DESIGN_SCHEMA_VERSION).toBe(API_DESIGNS_SCHEMA_VERSION);
    expect(syncPutBody('designs', { v: 1 }, 1000)).toEqual({
      design: { v: 1 },
      modifiedAt: 1000,
      schemaVersion: DESIGN_SCHEMA_VERSION,
    });
  });

  it('leaves other kinds as they were', () => {
    expect(syncPutBody('baseplates', { v: 1 }, 1000)).toEqual({
      baseplate: { v: 1 },
      modifiedAt: 1000,
    });
  });
});

describe('MISSING_DEPENDENCY_STATUS', () => {
  it('is the status the server refuses a write naming a mesh file it lacks with', () => {
    expect(MISSING_DEPENDENCY_STATUS).toBe(MESH_MISSING_STATUS);
  });
});

describe('the account a write names', () => {
  it('travels in the header and comes back in the code that the server uses', () => {
    expect(SYNC_ACCOUNT_HEADER).toBe(API_SYNC_ACCOUNT_HEADER);
    expect(ACCOUNT_MISMATCH_CODE).toBe(ErrorCode.ACCOUNT_MISMATCH);
  });
});
