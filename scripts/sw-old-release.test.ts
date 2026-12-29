import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fileOfOldRelease,
  keepOldReleaseScript,
  MAX_DEPLOYMENTS,
  MAX_OLD_FILES,
} from './sw-old-release';
import { skewProtectionOptions } from './skew-protection';

const HOST = 'https://host.test';
const PRECACHE = `gridfinity-v1-precache-v2-${HOST}/`;

class FakeCache {
  readonly entries = new Map<string, unknown>();
  put(key: { url: string } | string, value: unknown): Promise<void> {
    const url = typeof key === 'string' ? new URL(key, HOST).href : key.url;
    this.entries.delete(url);
    this.entries.set(url, value);
    return Promise.resolve();
  }
  keys = () => Promise.resolve([...this.entries.keys()].map((url) => ({ url })));
  match = (key: { url: string }) => Promise.resolve(this.entries.get(key.url));
  delete = (key: { url: string }) => Promise.resolve(this.entries.delete(key.url));
}

let stores: Map<string, FakeCache>;
const fetchFile = vi.fn();

const openCache = (name: string): FakeCache => {
  const cache = stores.get(name) ?? new FakeCache();
  stores.set(name, cache);
  return cache;
};
const caches = {
  keys: () => Promise.resolve([...stores.keys()]),
  open: (name: string) => Promise.resolve(openCache(name)),
  match: (url: string, { cacheName }: { cacheName: string }) =>
    Promise.resolve(stores.get(cacheName)?.entries.get(url)),
};

let workerScope: object = {};

async function install(deploymentId?: string): Promise<void> {
  let work: Promise<unknown> | undefined;
  workerScope = {
    addEventListener: (_type: string, handler: (event: unknown) => void) =>
      handler({ waitUntil: (promise: Promise<unknown>) => (work = promise) }),
  };
  runInNewContext(keepOldReleaseScript(deploymentId), {
    self: workerScope,
    caches,
    Response,
  });
  await work;
}

type Callback = (param: unknown) => Promise<unknown>;

const inWorker = (callback: unknown): Callback =>
  runInNewContext(`({ callback: ${String(callback)} }).callback`, {
    self: workerScope,
    caches,
    fetch: fetchFile,
    URL,
  }) as Callback;

const stored = (name: string, cachedResponse: unknown = null): Promise<unknown> =>
  inWorker(fileOfOldRelease.cachedResponseWillBeUsed)({
    request: { url: `${HOST}${name}` },
    cachedResponse,
  });

const release = (...names: string[]): void => {
  stores.set(PRECACHE, new FakeCache());
  for (const name of names) void openCache(PRECACHE).put(name, `body of ${name}`);
};

beforeEach(() => {
  stores = new Map();
  workerScope = {};
  fetchFile.mockReset();
});

describe('the stored files of the old release', () => {
  it('stay available after the new worker dropped them from the precache', async () => {
    release(
      '/assets/SettingsModal-old.js',
      '/assets/index-old.css',
      '/index.html?__WB_REVISION__=1'
    );
    await install();
    release('/assets/SettingsModal-new.js');

    expect(await stored('/assets/SettingsModal-old.js')).toBe(
      'body of /assets/SettingsModal-old.js'
    );
    expect(await stored('/assets/index-old.css')).toBe('body of /assets/index-old.css');
    expect(await stored('/index.html?__WB_REVISION__=1')).toBeUndefined();
    expect(await stored('/assets/other.js')).toBeUndefined();
    expect(await stored('/assets/SettingsModal-old.js', 'lazy copy')).toBe('lazy copy');
  });

  it('drops the files of the oldest release first', async () => {
    release('/assets/first.js');
    await install();
    release(...Array.from({ length: MAX_OLD_FILES }, (_, index) => `/assets/${index}.js`));
    await install();
    expect(await stored('/assets/first.js')).toBeUndefined();
    expect(await stored('/assets/0.js')).toBe('body of /assets/0.js');
  });

  it('stay within the limit when the storage is full before the last file', async () => {
    release(...Array.from({ length: MAX_OLD_FILES }, (_, index) => `/assets/${index}.js`));
    await install();
    release('/assets/next-a.js', '/assets/next-b.js', '/assets/next-c.js');
    const kept = openCache('old-release-files');
    const put = kept.put.bind(kept);
    vi.spyOn(kept, 'put').mockImplementation((key, value) =>
      kept.entries.size < MAX_OLD_FILES + 2
        ? put(key, value)
        : Promise.reject(new Error('QuotaExceededError'))
    );
    await install();
    expect(kept.entries.size).toBe(MAX_OLD_FILES);
    expect(await stored('/assets/1.js')).toBeUndefined();
    expect(await stored('/assets/next-b.js')).toBe('body of /assets/next-b.js');
  });

  it('does not stop the install when the storage fails', async () => {
    release('/assets/old.js');
    openCache(PRECACHE).keys = () => Promise.reject(new Error('QuotaExceededError'));
    await expect(install('dpl_new')).resolves.toBeUndefined();
  });
});

describe('a file that no store holds', () => {
  const env = { VERCEL_SKEW_PROTECTION_ENABLED: '1', VERCEL_DEPLOYMENT_ID: 'dpl_new' };
  const missing = { status: 404 };
  const request = { url: `${HOST}/assets/DesignerPage-old.js` };
  const answer = (): Promise<unknown> =>
    inWorker(skewProtectionOptions(env).plugins?.[0].fetchDidSucceed)({
      request,
      response: missing,
    });
  const askedFor = (init?: { headers: Record<string, string> }) => init?.headers['x-deployment-id'];

  it('comes from the earlier deployment that has it', async () => {
    for (const id of ['dpl_a', 'dpl_b', 'dpl_new']) await install(id);
    const old = { status: 200 };
    fetchFile.mockImplementation((_url: string, init?: { headers: Record<string, string> }) =>
      Promise.resolve(askedFor(init) === 'dpl_a' ? old : missing)
    );
    expect(await answer()).toBe(old);
    expect(
      fetchFile.mock.calls.map(([, init]) => askedFor(init as { headers: Record<string, string> }))
    ).toEqual([undefined, 'dpl_b', 'dpl_a']);
  });

  it('stays a 404 when no known deployment has it, after a limited number of requests', async () => {
    for (let index = 0; index < MAX_DEPLOYMENTS + 5; index++) await install(`dpl_${index}`);
    fetchFile.mockResolvedValue({ status: 404 });
    expect(await answer()).toBe(missing);
    expect(fetchFile).toHaveBeenCalledTimes(MAX_DEPLOYMENTS);
  });
});
