import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectErr, expectOk } from '@/test/testUtils';
import { readVersions, restoreVersion } from './versionsApi';

type Listener = (event: { type: string; kind: string; id: string; reason?: string }) => void;
const sync = vi.hoisted(() => ({
  calls: [] as string[],
  waiting: [] as { kind: string; id: string }[],
  listeners: new Set<Listener>(),
  flushNow: vi.fn(async () => undefined),
  pullServerChanges: vi.fn(async () => undefined),
}));

vi.mock('@/core/sync/engine', () => ({
  flushNow: sync.flushNow,
  getPendingEntries: () => Promise.resolve(sync.waiting),
  onEngineEvent: (listener: Listener) => {
    sync.listeners.add(listener);
    return () => sync.listeners.delete(listener);
  },
  pullServerChanges: sync.pullServerChanges,
}));

const ID = '11111111-2222-3333-4444-555555555555';
const VERSION = {
  id: ID,
  kind: 'layout' as const,
  itemId: 'aaaaaaaa-2222-3333-4444-555555555555',
  name: 'Bench drawer',
  cause: 'change',
  by: 'Claude',
  createdAt: Date.UTC(2026, 10, 3, 12),
  note: 'Add a layer for the long tools',
};

const fetchMock = vi.fn<typeof fetch>();

function answerWith(status: number, body?: unknown): void {
  fetchMock.mockImplementationOnce(async () => {
    sync.calls.push('fetch');
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  sync.calls.length = 0;
  sync.waiting = [];
  sync.listeners.clear();
  sync.flushNow.mockImplementation(async () => {
    sync.calls.push('flush');
  });
  sync.pullServerChanges.mockImplementation(async () => {
    sync.calls.push('pull');
  });
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('readVersions', () => {
  it('gives the versions and the days that the server keeps them', async () => {
    answerWith(200, { versions: [VERSION], keptDays: 30 });
    const kept = expectOk(await readVersions());
    expect(kept.keptDays).toBe(30);
    expect(kept.versions).toEqual([{ ...VERSION, byMaker: false }]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/oauth/versions');
  });

  it('marks a copy that a restore in the app made', async () => {
    answerWith(200, {
      versions: [{ ...VERSION, cause: 'restore', by: 'the maker, in the app' }],
      keptDays: 30,
    });
    expect(expectOk(await readVersions()).versions[0]?.byMaker).toBe(true);
  });

  it('leaves out a record that it cannot read, and keeps the others', async () => {
    answerWith(200, {
      versions: [{ id: 'unreadable' }, VERSION, { ...VERSION, extra: true }],
      keptDays: 30,
    });
    expect(expectOk(await readVersions()).versions).toHaveLength(1);
  });

  it.each([
    ['a server error', 503, undefined],
    ['a body with no list', 200, { keptDays: 30 }],
    ['a body with no days', 200, { versions: [] }],
  ])('fails on %s', async (_name, status, body) => {
    answerWith(status, body);
    expect(expectErr(await readVersions())).toBe('failed');
  });

  it('fails when the network fails', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(expectErr(await readVersions())).toBe('failed');
  });
});

describe('restoreVersion', () => {
  it('sends the changes that wait on this device first, then restores, then reads the result', async () => {
    answerWith(200, { kind: 'layout', itemId: VERSION.itemId, name: VERSION.name });
    expectOk(await restoreVersion(VERSION));
    expect(sync.calls).toEqual(['flush', 'fetch', 'pull']);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/oauth/versions');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(init?.body).toBe(JSON.stringify({ id: ID }));
  });

  it('restores nothing while a change to the item waits on this device', async () => {
    sync.waiting = [{ kind: 'layouts', id: VERSION.itemId }];
    expect(expectErr(await restoreVersion(VERSION))).toBe('unsent');
    expect(sync.calls).toEqual(['flush']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['gave-up', 'quota', 'deleted-elsewhere'])(
    'restores nothing when the flush ends with the push of the item refused (%s)',
    async (reason) => {
      sync.flushNow.mockImplementation(async () => {
        for (const listener of sync.listeners) {
          listener({ type: 'sync-error', reason, kind: 'layouts', id: VERSION.itemId });
        }
      });
      expect(expectErr(await restoreVersion(VERSION))).toBe('unsent');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(sync.listeners.size).toBe(0);
    }
  );

  it('restores when the flush reports another item, or the server copy over this one', async () => {
    sync.flushNow.mockImplementation(async () => {
      for (const listener of sync.listeners) {
        listener({ type: 'sync-error', reason: 'gave-up', kind: 'layouts', id: 'another' });
        listener({ type: 'sync-error', reason: 'gave-up', kind: 'designs', id: VERSION.itemId });
        listener({ type: 'remote-replaced-local', kind: 'layouts', id: VERSION.itemId });
      }
    });
    answerWith(200, { kind: 'layout', itemId: VERSION.itemId, name: VERSION.name });
    expectOk(await restoreVersion(VERSION));
    expect(sync.listeners.size).toBe(0);
  });

  it('restores while a change to another item waits', async () => {
    sync.waiting = [
      { kind: 'layouts', id: 'bbbbbbbb-2222-3333-4444-555555555555' },
      { kind: 'designs', id: VERSION.itemId },
      { kind: 'baseplates', id: VERSION.itemId },
    ];
    answerWith(200, { kind: 'layout', itemId: VERSION.itemId, name: VERSION.name });
    expectOk(await restoreVersion(VERSION));
  });

  it('looks for a waiting change of a bin design under its own kind', async () => {
    sync.waiting = [{ kind: 'designs', id: 'design_1_abc123' }];
    const design = { id: ID, kind: 'design' as const, itemId: 'design_1_abc123' };
    expect(expectErr(await restoreVersion(design))).toBe('unsent');
  });

  it('does not wait for the read of the result', async () => {
    sync.pullServerChanges.mockImplementation(() => new Promise(() => undefined));
    answerWith(200, { kind: 'layout', itemId: VERSION.itemId, name: VERSION.name });
    expectOk(await restoreVersion(VERSION));
  });

  it.each([
    ['a copy that is the same as the item', 409, { reason: 'refused', detail: 'same' }, 'same'],
    ['settings that changed', 409, { reason: 'refused', detail: 'settings' }, 'settings'],
    ['an item that changed during the restore', 409, { reason: 'changed' }, 'changed'],
    ['an account with no room', 409, { reason: 'quota' }, 'quota'],
    ['a refusal with no known cause', 409, { reason: 'refused' }, 'failed'],
    ['a refusal with no body', 409, undefined, 'failed'],
    ['a copy that is gone', 404, { reason: 'gone' }, 'gone'],
    ['too many requests', 429, { reason: 'rate' }, 'failed'],
    ['a server that is not available', 503, { reason: 'unavailable' }, 'failed'],
  ] as const)('names %s', async (_name, status, body, refusal) => {
    answerWith(status, body);
    expect(expectErr(await restoreVersion(VERSION))).toBe(refusal);
    expect(sync.pullServerChanges).not.toHaveBeenCalled();
  });

  it('fails when the network fails', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(expectErr(await restoreVersion(VERSION))).toBe('failed');
  });
});
