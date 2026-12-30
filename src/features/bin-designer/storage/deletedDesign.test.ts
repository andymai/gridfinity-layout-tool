// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trackDesignCreated } from '@/shared/analytics/posthog';
import { designId } from '@/core/types';
import { reloadAfter, saveEdits } from '@/shared/pwa/saveBeforeReload';
import { stampAfter } from '@/shared/utils/editStamp';
import { expectErr, expectOk } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { subscribe } from '../sync/designerEvents';
import { subscribe as subscribeVersions } from '../sync/designVersionEvents';
import { deleteDesignToRestore, restoreDesign } from './deletedDesign';
import { DESIGN_VERSIONS_STORE, closeDesignerDb, getDb } from './designerDb';
import { createVariant, loadDesign, saveDesign } from './DesignerStorage';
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
  const copy = expectOk(await deleteDesignToRestore(ID, () => true));
  if (copy === null) throw new Error('kept');
  return { saved, version, copy, deletedAt: stampAfter(Date.parse(copy.design.updatedAt)) };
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

  it('brings back the design and its versions, newer than their delete', async () => {
    const { saved, version, copy, deletedAt } = await deleted();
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
    expect(Date.parse(back.updatedAt)).toBeGreaterThan(deletedAt);
    expect(events).toEqual([{ type: 'put', id: ID, updatedAt: back.updatedAt }]);
    const record = expectOk(await getDesignVersionRecord(version.id));
    expect(record).toMatchObject({ name: 'First', createdAt: version.createdAt });
    expect(Date.parse(record?.updatedAt ?? '')).toBeGreaterThan(deletedAt);
    expect(trackDesignCreated).toHaveBeenCalledOnce();
  });

  it('stamps the design and its versions past their delete when the clock went back since', async () => {
    const { copy, version } = await deleted();
    const deletedAt = Date.now() + 10_000;
    expectOk(await restoreDesign({ ...copy, deletedAt }));
    const back = expectOk(await loadDesign(ID));
    expect(Date.parse(back.updatedAt)).toBe(deletedAt + 1);
    const record = expectOk(await getDesignVersionRecord(version.id));
    expect(Date.parse(record?.updatedAt ?? '')).toBe(deletedAt + 1);
  });

  it('goes over an old copy that sync pulled before the server got the delete', async () => {
    const { copy, version } = await deleted();
    const remoteModifiedAt = Date.parse(copy.design.updatedAt);
    expectOk(await saveDesign({ ...copy.design, remoteModifiedAt }));
    const events: string[] = [];
    const stop = subscribe(({ type }) => events.push(type));
    const back = expectOk(await restoreDesign(copy));
    stop();
    expect(Date.parse(back.updatedAt)).toBeGreaterThan(remoteModifiedAt);
    expect(events).toEqual(['put']);
    expect(expectOk(await getDesignVersionRecord(version.id))?.name).toBe('First');
  });

  it('leaves a later copy that is back already as it is', async () => {
    const { copy: made } = await deleted();
    const updatedAt = new Date(Date.parse(made.design.updatedAt) - 1000).toISOString();
    const copy = { ...made, design: { ...made.design, updatedAt } };
    const params = DEFAULT_BIN_PARAMS;
    const base = { id: ID, params, thumbnail: null, exportFileNameConfig: null };
    expectOk(await saveDesign({ ...base, name: 'From another tab' }));
    expect(expectOk(await restoreDesign(copy)).name).toBe('From another tab');
    expect(expectOk(await loadDesign(ID)).name).toBe('From another tab');
  });

  it('lets the page reload when an edit of the deleted design could not be saved', async () => {
    const base = { params: DEFAULT_BIN_PARAMS, thumbnail: null, exportFileNameConfig: null };
    expectOk(await saveDesign({ ...base, id: ID, name: 'Vice Grips' }));
    reloadAfter(`design:${ID}`, Promise.resolve(false));
    expect(await saveEdits()).toBe(false);
    expectOk(await deleteDesignToRestore(ID, () => true));
    expect(await saveEdits()).toBe(true);
  });

  it('gives an error for a design that is not there', async () => {
    const gone = await deleteDesignToRestore(designId('gone'), () => true);
    expect(expectErr(gone).code).toBe('STORAGE_NOT_FOUND');
  });

  it('keeps a design and its versions when the stored one moved on', async () => {
    const base = {
      id: ID,
      params: DEFAULT_BIN_PARAMS,
      thumbnail: null,
      exportFileNameConfig: null,
    };
    expectOk(await saveDesign({ ...base, name: 'Theirs' }));
    const content = { name: 'First', params: DEFAULT_BIN_PARAMS };
    expectOk(await createDesignVersion(ID, 'First', content, null));
    const seen: string[] = [];
    const kept = await deleteDesignToRestore(ID, ({ name }) => {
      seen.push(name);
      return false;
    });
    expect(expectOk(kept)).toBeNull();
    expect(seen).toEqual(['Theirs']);
    expect(expectOk(await loadDesign(ID)).name).toBe('Theirs');
    expect(expectOk(await listDesignVersions(ID))).toHaveLength(1);
  });

  it('keeps a design that a variant follows, also when the variant is new', async () => {
    const base = { params: DEFAULT_BIN_PARAMS, thumbnail: null, exportFileNameConfig: null };
    expectOk(await saveDesign({ ...base, id: ID, name: 'Vice Grips' }));
    expectOk(await createVariant(ID, 'Small', {}));
    expect(expectOk(await deleteDesignToRestore(ID, () => true))).toBeNull();
    expect(expectOk(await loadDesign(ID)).name).toBe('Vice Grips');
  });

  it('keeps a later version, goes over a pulled old one, and adds the missing ones to a later copy', async () => {
    const { copy, version } = await deleted();
    const [old] = copy.versions;
    const db = await getDb();
    const time = Date.parse(old.updatedAt ?? old.createdAt);
    const updatedAt = new Date(time + 1).toISOString();
    await db.put(DESIGN_VERSIONS_STORE, { ...old, name: 'Renamed', updatedAt });
    expectOk(await restoreDesign(copy));
    expect(expectOk(await getDesignVersionRecord(version.id))?.name).toBe('Renamed');
    await db.put(DESIGN_VERSIONS_STORE, old);
    const announced: string[] = [];
    const stop = subscribeVersions((event) => announced.push(`${event.type} ${event.id}`));
    expectOk(await restoreDesign(copy));
    stop();
    expect(announced).toEqual([`put ${version.id}`]);
    const pulled = expectOk(await getDesignVersionRecord(version.id));
    expect(Date.parse(pulled?.updatedAt ?? '')).toBeGreaterThan(time + 1);
    await db.delete(DESIGN_VERSIONS_STORE, version.id);
    expectOk(await restoreDesign(copy));
    expect(expectOk(await getDesignVersionRecord(version.id))?.name).toBe('First');
  });

  it('stamps a version that was never edited past its capture on a fast clock', async () => {
    const { copy, version } = await deleted();
    const ahead = Date.now() + 3_600_000;
    const { updatedAt: _updatedAt, ...captured } = copy.versions[0];
    const versions = [{ ...captured, createdAt: new Date(ahead).toISOString() }];
    expectOk(await restoreDesign({ ...copy, versions }));
    const record = expectOk(await getDesignVersionRecord(version.id));
    expect(Date.parse(record?.updatedAt ?? '')).toBeGreaterThan(ahead + 1);
  });

  it('stamps the design and its versions past the times of a device with a fast clock', async () => {
    const { copy, version } = await deleted();
    const ahead = Date.now() + 3_600_000;
    const updatedAt = new Date(ahead).toISOString();
    const versions = copy.versions.map((one) => ({ ...one, updatedAt }));
    expectOk(await restoreDesign({ ...copy, design: { ...copy.design, updatedAt }, versions }));
    const back = expectOk(await loadDesign(ID));
    expect(Date.parse(back.updatedAt)).toBeGreaterThan(ahead + 1);
    const record = expectOk(await getDesignVersionRecord(version.id));
    expect(Date.parse(record?.updatedAt ?? '')).toBeGreaterThan(ahead + 1);
  });
});
