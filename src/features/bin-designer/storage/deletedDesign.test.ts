// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trackDesignCreated } from '@/shared/analytics/posthog';
import { designId } from '@/core/types';
import { expectErr, expectOk } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { subscribe } from '../sync/designerEvents';
import { copyDesignToRestore, restoreDesign } from './deletedDesign';
import { closeDesignerDb } from './designerDb';
import { deleteDesign, loadDesign, saveDesign } from './DesignerStorage';
import {
  createDesignVersion,
  getDesignVersionRecord,
  listDesignVersions,
} from './DesignVersionService';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

const ID = designId('design_vice');

async function deleted() {
  const saved = expectOk(
    await saveDesign({
      id: ID,
      name: 'Vice Grips',
      params: DEFAULT_BIN_PARAMS,
      thumbnail: 'data:image/png;base64,AA',
      exportFileNameConfig: null,
      tags: ['tools'],
      publishedId: 'pub1',
    })
  );
  const content = { name: 'First', params: DEFAULT_BIN_PARAMS };
  const { version } = expectOk(await createDesignVersion(ID, 'First', content, null));
  const copy = expectOk(await copyDesignToRestore(ID));
  expectOk(await deleteDesign(ID));
  return { saved, version, copy, serverStamp: Date.now() + 60_000 };
}

describe('restoreDesign', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    closeDesignerDb();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('gridfinity-designer-v1');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('delete failed'));
    });
  });

  it('brings back the design and its versions, newer than a delete that the server stamps a minute later', async () => {
    const { saved, version, copy, serverStamp } = await deleted();
    expect(expectOk(await listDesignVersions(ID))).toEqual([]);
    const events: { type: string; updatedAt?: string }[] = [];
    const stop = subscribe((event) => events.push(event));
    expectOk(await restoreDesign(copy));
    stop();
    const back = expectOk(await loadDesign(ID));
    expect(back).toMatchObject({
      name: 'Vice Grips',
      createdAt: saved.createdAt,
      tags: ['tools'],
      publishedId: 'pub1',
      thumbnail: saved.thumbnail,
    });
    expect(Date.parse(back.updatedAt)).toBeGreaterThan(serverStamp);
    expect(events).toEqual([{ type: 'put', id: ID, updatedAt: back.updatedAt }]);
    const record = expectOk(await getDesignVersionRecord(version.id));
    expect(record).toMatchObject({ name: 'First', createdAt: version.createdAt });
    expect(Date.parse(record?.updatedAt ?? '')).toBeGreaterThan(serverStamp);
    expect(trackDesignCreated).toHaveBeenCalledOnce();
  });

  it('leaves a design that is back already as it is', async () => {
    const { copy } = await deleted();
    const params = DEFAULT_BIN_PARAMS;
    const base = { id: ID, params, thumbnail: null, exportFileNameConfig: null };
    expectOk(await saveDesign({ ...base, name: 'From another tab' }));
    expect(expectOk(await restoreDesign(copy)).name).toBe('From another tab');
    expect(expectOk(await loadDesign(ID)).name).toBe('From another tab');
  });

  it('gives an error for a design that is not there', async () => {
    expect(expectErr(await copyDesignToRestore(designId('gone'))).code).toBe('STORAGE_NOT_FOUND');
  });
});
