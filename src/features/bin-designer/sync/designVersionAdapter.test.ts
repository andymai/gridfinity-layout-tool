// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: () => {} }));
vi.mock('@/shared/generation/meshStore', async (importOriginal) => {
  const actual = await importOriginal<typeof MeshStore>();
  return { ...actual, putMeshFile: vi.fn(actual.putMeshFile) };
});

import { designAdapter } from './designAdapter';
import { designVersionAdapter } from './designVersionAdapter';
import { __resetForTests as resetVersionEvents } from './designVersionEvents';
import { deleteDesignToRestore } from '@/features/bin-designer/storage/deletedDesign';
import {
  closeDesignerDb,
  DESIGN_VERSIONS_STORE,
  getDb,
} from '@/features/bin-designer/storage/designerDb';
import {
  createDesignVersion,
  getDesignVersionRecord,
  listDesignVersions,
  deleteDesignVersion,
  renameDesignVersion,
  readDesignVersion,
} from '@/features/bin-designer/storage/DesignVersionService';
import { deleteDesign, saveDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { expectOk } from '@/test/testUtils';
import { designId } from '@/core/types';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { MAX_VERSIONS_PER_DESIGN } from '@/features/bin-designer/types';
import type { DesignVersionContent } from '@/features/bin-designer/types';
import { putMeshFile } from '@/shared/generation/meshStore';
import type * as MeshStore from '@/shared/generation/meshStore';

const DESIGN = designId('design_adapter_test');

async function seedVersion(name = 'v1') {
  return expectOk(
    await createDesignVersion(
      DESIGN,
      name,
      { name: 'Router Bit Holder', params: DEFAULT_BIN_PARAMS },
      // A stored thumbnail must never reach the wire.
      'data:image/png;base64,AAAA'
    )
  ).version;
}

describe('designVersionAdapter', () => {
  beforeEach(async () => {
    resetVersionEvents();
    closeDesignerDb();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(new Error(req.error?.message ?? 'delete failed'));
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('list and get', () => {
    it('rejects when storage cannot be read, so that it does not look empty', async () => {
      vi.spyOn(indexedDB, 'open').mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
      await expect(designVersionAdapter.list()).rejects.toThrow('listAllDesignVersions failed');
    });

    it.each(['get', 'preparePush'] as const)(
      '%s rejects when storage cannot be read, so that the version stays queued',
      async (read) => {
        const saved = await seedVersion();
        closeDesignerDb();
        vi.spyOn(indexedDB, 'open').mockImplementation(() => {
          throw new DOMException('denied', 'SecurityError');
        });
        await expect(designVersionAdapter[read]?.(saved.id)).rejects.toThrow(
          `getDesignVersionRecord failed for ${saved.id}`
        );
      }
    );

    it('exposes a stored version with its content decompressed', async () => {
      const saved = await seedVersion('0.2 mm');

      const items = await designVersionAdapter.list();

      expect(items).toHaveLength(1);
      expect(items[0].id).toBe(saved.id);
      expect(items[0].payload.designId).toBe(DESIGN);
      expect(items[0].payload.name).toBe('0.2 mm');
      // Plain object on the wire so the server can run the designer validator.
      expect((items[0].payload.content as { params: unknown }).params).toEqual(DEFAULT_BIN_PARAMS);
    });

    // A base64 PNG would consume most of MAX_PAYLOAD_BYTES on its own.
    it('never puts a thumbnail on the wire', async () => {
      await seedVersion();

      const items = await designVersionAdapter.list();

      expect(JSON.stringify(items[0].payload)).not.toContain('base64');
      expect('thumbnail' in items[0].payload).toBe(false);
    });

    it('returns null for an id it does not hold', async () => {
      expect(await designVersionAdapter.get('missing')).toBeNull();
    });

    it('gets one version by id', async () => {
      const saved = await seedVersion('named');
      const item = await designVersionAdapter.get(saved.id);
      expect(item?.payload.name).toBe('named');
    });
  });

  describe('design kinds', () => {
    const envelope = { width: 2, depth: 2, gridUnitMm: 42, heightUnitMm: 7 };

    async function seedContent(content: DesignVersionContent) {
      return expectOk(await createDesignVersion(DESIGN, 'v', content, null)).version;
    }

    it('keeps a tool-rack version off the wire', async () => {
      const saved = await seedContent({
        name: 'Old rack',
        kind: 'toolRack',
        envelope,
        structure: { kind: 'toolRack', finAngleDeg: 20 },
      });

      expect(await designVersionAdapter.list()).toEqual([]);
      expect(await designVersionAdapter.get(saved.id)).toBeNull();
    });

    it('syncs an imported-mesh version', async () => {
      const content = {
        name: 'Scanned Part',
        kind: 'importedMesh',
        envelope,
        structure: {
          kind: 'importedMesh',
          heightUnits: 3,
          asset: {
            name: 'part',
            hash: 'f'.repeat(64),
            triangleCount: 4,
            sizeMm: { x: 40, y: 40, z: 21 },
            bytes: 900,
          },
        },
      };
      const saved = await seedContent(content);

      const listed = await designVersionAdapter.list();
      expect(listed.map((item) => [item.id, item.payload.content])).toEqual([[saved.id, content]]);
    });

    it('still syncs an assembly version', async () => {
      const saved = await seedContent({
        name: 'Pliers Rack',
        kind: 'assembly',
        envelope,
        structure: {
          kind: 'assembly',
          schemaVersion: 1,
          base: { floorThickness: 2 },
          mirrorAxis: 'x',
          parts: [],
        },
      });

      expect((await designVersionAdapter.list()).map((item) => item.id)).toEqual([saved.id]);
      expect(await designVersionAdapter.get(saved.id)).not.toBeNull();
    });
  });

  describe('applyRemote', () => {
    it('stores a pulled version so the history list can read it', async () => {
      await designVersionAdapter.applyRemote({
        id: '11111111-2222-3333-4444-555555555555',
        modifiedAt: Date.parse('2026-08-01T00:00:00.000Z'),
        payload: {
          designId: DESIGN,
          name: 'from another device',
          content: { name: 'Router Bit Holder', params: DEFAULT_BIN_PARAMS },
          createdAt: '2026-08-01T00:00:00.000Z',
          origin: 'manual',
          pinned: true,
        },
      });

      const versions = expectOk(await listDesignVersions(DESIGN));
      expect(versions).toHaveLength(1);
      expect(versions[0].name).toBe('from another device');
      expect(versions[0].pinned).toBe(true);
      // Not synced; the local regenerator fills one in from the params.
      expect(versions[0].thumbnail).toBeNull();
    });

    it('re-compresses the pulled content so a local read round-trips', async () => {
      const id = '11111111-2222-3333-4444-666666666666';
      await designVersionAdapter.applyRemote({
        id,
        modifiedAt: Date.now(),
        payload: {
          designId: DESIGN,
          name: 'pulled',
          content: { name: 'Router Bit Holder', params: DEFAULT_BIN_PARAMS },
          createdAt: new Date().toISOString(),
          origin: 'manual',
        },
      });

      expect(expectOk(await readDesignVersion(id)).params).toEqual(DEFAULT_BIN_PARAMS);
    });

    // An unrecognised origin from a newer client must not corrupt the record.
    it('falls back to manual for an unknown origin', async () => {
      const id = '11111111-2222-3333-4444-777777777777';
      await designVersionAdapter.applyRemote({
        id,
        modifiedAt: Date.now(),
        payload: {
          designId: DESIGN,
          name: 'odd',
          content: { name: 'x' },
          createdAt: new Date().toISOString(),
          origin: 'something-new',
        },
      });

      expect(expectOk(await listDesignVersions(DESIGN))[0].origin).toBe('manual');
    });

    it('fails when the version cannot be stored', async () => {
      const id = '11111111-2222-3333-4444-bbbbbbbbbbbb';
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      });

      await expect(
        designVersionAdapter.applyRemote({
          id,
          modifiedAt: Date.now(),
          payload: {
            designId: DESIGN,
            name: 'pulled',
            content: { name: 'x', params: DEFAULT_BIN_PARAMS },
            createdAt: new Date().toISOString(),
            origin: 'manual',
          },
        })
      ).rejects.toMatchObject({
        message: expect.stringContaining(id),
        cause: { code: 'STORAGE_UNAVAILABLE' },
      });
    });

    it('fails when the version cannot be removed', async () => {
      const saved = await seedVersion();
      vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => {
        throw new DOMException('read only', 'ReadOnlyError');
      });

      await expect(designVersionAdapter.applyRemoteDelete(saved.id)).rejects.toMatchObject({
        message: expect.stringContaining(saved.id),
        cause: { code: 'STORAGE_UNAVAILABLE' },
      });
    });

    it('removes a version the cloud says is gone', async () => {
      const saved = await seedVersion();

      await designVersionAdapter.applyRemoteDelete(saved.id);

      expect(expectOk(await listDesignVersions(DESIGN))).toEqual([]);
    });
  });

  describe('applyRemote beside a change on this device', () => {
    const pull = (
      id: string,
      modifiedAt: number,
      onKeptLocal?: () => void,
      params: unknown = DEFAULT_BIN_PARAMS
    ): Promise<void> =>
      designVersionAdapter.applyRemote(
        {
          id,
          modifiedAt,
          payload: {
            designId: DESIGN,
            name: 'remote',
            content: { name: 'Router Bit Holder', params },
            createdAt: new Date(modifiedAt).toISOString(),
            origin: 'manual',
          },
        },
        onKeptLocal
      );
    const storedName = async (id: string) =>
      expectOk(await getDesignVersionRecord(id))?.name ?? null;

    it('keeps a rename made while the pull waits for a mesh file', async () => {
      const saved = await seedVersion();
      const outline = [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 0, y: 30 },
      ];
      const asset = {
        name: 'wrench',
        data: 'AAAA',
        triangleCount: 4,
        sizeMm: { x: 30, y: 30, z: 30 },
        outlines: [outline],
      };
      const params = { ...DEFAULT_BIN_PARAMS, meshAssets: { m1: asset } };
      let finishMesh = (): void => undefined;
      vi.mocked(putMeshFile).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishMesh = () => resolve(null);
          })
      );
      const onKeptLocal = vi.fn();
      const pulledAt = Date.parse(saved.createdAt) + 1;

      const pulling = pull(saved.id, pulledAt, onKeptLocal, params);
      await vi.waitFor(() => expect(putMeshFile).toHaveBeenCalled());
      await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(pulledAt));
      expectOk(await renameDesignVersion(saved.id, 'Mine'));
      finishMesh();
      await pulling;

      expect(await storedName(saved.id)).toBe('Mine');
      expect(onKeptLocal).toHaveBeenCalledOnce();
    });

    it.each([
      ['a newer version', 1],
      ['a version with the same time', 0],
    ])('takes %s', async (_label, later) => {
      const saved = await seedVersion();
      const renamed = expectOk(await renameDesignVersion(saved.id, 'Mine'));
      const onKeptLocal = vi.fn();

      await pull(saved.id, Date.parse(renamed.updatedAt ?? '') + later, onKeptLocal);

      expect(await storedName(saved.id)).toBe('remote');
      expect(onKeptLocal).not.toHaveBeenCalled();
    });

    it('replaces a later version that cannot be read', async () => {
      const saved = await seedVersion();
      const record = expectOk(await getDesignVersionRecord(saved.id));
      await (await getDb()).put(DESIGN_VERSIONS_STORE, { ...record, content: '' });
      const onKeptLocal = vi.fn();

      await pull(saved.id, Date.parse(saved.createdAt) - 1, onKeptLocal);

      expect(await storedName(saved.id)).toBe('remote');
      expect(onKeptLocal).not.toHaveBeenCalled();
    });

    it('lets no save of another tab land between the compare and the write', async () => {
      const saved = await seedVersion();
      const record = expectOk(await getDesignVersionRecord(saved.id));
      const pulledAt = Date.parse(saved.createdAt) + 1;
      const updatedAt = new Date(pulledAt + 1).toISOString();
      const db = await getDb();
      const saves: Promise<unknown>[] = [];
      const read = IDBObjectStore.prototype.get;
      vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementationOnce(function (
        this: IDBObjectStore,
        key
      ) {
        const request = read.call(this, key);
        saves.push(db.put(DESIGN_VERSIONS_STORE, { ...record, name: 'other tab', updatedAt }));
        return request;
      });

      await pull(saved.id, pulledAt);
      await Promise.all(saves);

      expect(saves).toHaveLength(1);
      expect(await storedName(saved.id)).toBe('other tab');
    });
  });

  describe('subscribe', () => {
    it('reports a local save as a put', async () => {
      const changes: AdapterChange[] = [];
      const unsubscribe = designVersionAdapter.subscribe((c) => changes.push(c));

      const saved = await seedVersion();
      unsubscribe();

      expect(changes).toContainEqual(expect.objectContaining({ kind: 'put', id: saved.id }));
    });

    it('reports a local delete', async () => {
      const saved = await seedVersion();
      const changes: AdapterChange[] = [];
      const unsubscribe = designVersionAdapter.subscribe((c) => changes.push(c));

      expectOk(await deleteDesignVersion(saved.id));
      unsubscribe();

      expect(changes).toContainEqual(expect.objectContaining({ kind: 'delete', id: saved.id }));
    });

    describe('for a copy that is ahead of the clock', () => {
      const ahead = Date.now() + 3_600_000;
      const setClockAhead = () => vi.useFakeTimers({ toFake: ['Date'], now: ahead });
      afterEach(() => vi.useRealTimers());

      it.each([
        ['a version', deleteDesignVersion, false],
        ['a design', () => deleteDesign(DESIGN), true],
        ['a design to restore', () => deleteDesignToRestore(DESIGN, () => true), true],
      ])('gives the delete of %s a later time', async (_name, remove, takesDesign) => {
        const design = { id: DESIGN, name: 'Holder', params: DEFAULT_BIN_PARAMS };
        setClockAhead();
        expectOk(await saveDesign({ ...design, thumbnail: null, exportFileNameConfig: null }));
        const { id } = await seedVersion();
        vi.useRealTimers();
        const changes: AdapterChange[] = [];
        const stopVersions = designVersionAdapter.subscribe((c) => changes.push(c));
        const stopDesigns = designAdapter.subscribe((c) => changes.push(c));

        expect((await remove(id)).ok).toBe(true);
        stopVersions();
        stopDesigns();

        const deleted = takesDesign ? [id, DESIGN] : [id];
        expect(changes).toEqual(
          deleted.map((gone) => ({ kind: 'delete', id: gone, modifiedAt: ahead + 1 }))
        );
      });

      it('gives the delete of an evicted version a later time', async () => {
        setClockAhead();
        for (let i = 0; i < MAX_VERSIONS_PER_DESIGN; i++) await seedVersion();
        vi.useRealTimers();
        const changes: AdapterChange[] = [];
        const unsubscribe = designVersionAdapter.subscribe((c) => changes.push(c));

        await seedVersion();
        unsubscribe();

        const times = changes.flatMap((c) => (c.kind === 'delete' ? [c.modifiedAt] : []));
        expect(times).toEqual([ahead + 1]);
      });
    });

    // `engine.sendOne` re-reads the item at push time and sends THAT mtime, so
    // the adapter, not just the event, has to report the edit time. Reporting
    // `createdAt` would push a stale timestamp that loses LWW forever.
    it('reports a renamed version’s edit time, not its capture time', async () => {
      const saved = await seedVersion();
      await new Promise((r) => setTimeout(r, 5));

      expectOk(await renameDesignVersion(saved.id, 'renamed'));

      const item = await designVersionAdapter.get(saved.id);
      expect(item?.modifiedAt).toBeGreaterThan(Date.parse(saved.createdAt));
    });

    it('reports the capture time for a version that was never edited', async () => {
      const saved = await seedVersion();

      const item = await designVersionAdapter.get(saved.id);

      expect(item?.modifiedAt).toBe(Date.parse(saved.createdAt));
    });

    // Otherwise the receiving device pushes back `createdAt` and the two trade
    // stale writes forever.
    it('keeps the edit time across a pull', async () => {
      const id = '11111111-2222-3333-4444-aaaaaaaaaaaa';
      const edited = Date.parse('2026-08-10T00:00:00.000Z');
      await designVersionAdapter.applyRemote({
        id,
        modifiedAt: edited,
        payload: {
          designId: DESIGN,
          name: 'renamed elsewhere',
          content: { name: 'x', params: DEFAULT_BIN_PARAMS },
          createdAt: '2026-08-01T00:00:00.000Z',
          origin: 'manual',
        },
      });

      const item = await designVersionAdapter.get(id);
      expect(item?.modifiedAt).toBe(edited);
    });

    // A pulled write must not re-arm a filter that then swallows the next real
    // local edit to the same version.
    it('does not suppress the local change that follows a remote write', async () => {
      const id = '11111111-2222-3333-4444-999999999999';
      await designVersionAdapter.applyRemote({
        id,
        modifiedAt: Date.now(),
        payload: {
          designId: DESIGN,
          name: 'pulled',
          content: { name: 'x', params: DEFAULT_BIN_PARAMS },
          createdAt: new Date().toISOString(),
          origin: 'manual',
        },
      });

      const changes: AdapterChange[] = [];
      const unsubscribe = designVersionAdapter.subscribe((c) => changes.push(c));
      expectOk(await renameDesignVersion(id, 'renamed locally'));
      unsubscribe();

      expect(changes).toContainEqual(expect.objectContaining({ kind: 'put', id }));
    });

    // Otherwise the engine's own listener turns every pull straight back into a push.
    it('stays silent when a remote change is applied', async () => {
      const changes: AdapterChange[] = [];
      const unsubscribe = designVersionAdapter.subscribe((c) => changes.push(c));

      await designVersionAdapter.applyRemote({
        id: '11111111-2222-3333-4444-888888888888',
        modifiedAt: Date.now(),
        payload: {
          designId: DESIGN,
          name: 'pulled',
          content: { name: 'x' },
          createdAt: new Date().toISOString(),
          origin: 'manual',
        },
      });
      await designVersionAdapter.applyRemoteDelete('11111111-2222-3333-4444-888888888888');
      unsubscribe();

      expect(changes).toEqual([]);
    });

    // The other device can still undo its delete, and the design then needs its versions.
    it.each([
      ['another device', () => designAdapter.applyRemoteDelete(DESIGN), 0],
      ['this tab', () => deleteDesign(DESIGN), 1],
    ] as const)(
      'removes the versions with a design that %s deleted',
      async (_who, remove, told) => {
        const design = { id: DESIGN, name: 'Holder', params: DEFAULT_BIN_PARAMS };
        expectOk(await saveDesign({ ...design, thumbnail: null, exportFileNameConfig: null }));
        await seedVersion();
        const changes: AdapterChange[] = [];
        const unsubscribe = designVersionAdapter.subscribe((c) => changes.push(c));

        await remove();
        unsubscribe();

        expect(expectOk(await listDesignVersions(DESIGN))).toEqual([]);
        expect(changes).toHaveLength(told);
      }
    );
  });
});
