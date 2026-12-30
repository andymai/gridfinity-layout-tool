/**
 * The bin-files link: a GET makes the design's print file once and redirects
 * to it, and every path that makes no file says why.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { runBaseplateSetup, runDesignBin } from '../_lib/agent/index.js';
import { TooManyColorsError } from '../_lib/binFiles/index.js';
import type * as BinFiles from '../_lib/binFiles/index.js';

interface Entry {
  value: string;
  expiresAt: number;
}

const mocks = vi.hoisted(() => ({
  store: new Map<string, { value: string; expiresAt: number }>(),
  blobs: new Map<string, string>(),
  checkRateLimit: vi.fn(),
  makeBinFile: vi.fn(),
  makeBaseplateFile: vi.fn(),
  makeLayoutFile: vi.fn(),
  hasRedis: true,
}));

function fakeRedis() {
  const live = (key: string): Entry | undefined => {
    const entry = mocks.store.get(key);
    return entry && entry.expiresAt > Date.now() ? entry : undefined;
  };
  return {
    get: async (key: string) => live(key)?.value ?? null,
    set: async (key: string, value: string, _ex: 'EX', seconds: number, nx?: 'NX') => {
      if (nx === 'NX' && live(key)) return null;
      mocks.store.set(key, { value, expiresAt: Date.now() + seconds * 1000 });
      return 'OK';
    },
    // Only the claim's compare-and-delete calls eval.
    eval: async (_script: string, _keys: number, key: string, token: string) => {
      if (live(key)?.value !== token) return 0;
      mocks.store.delete(key);
      return 1;
    },
    multi() {
      let result = 0;
      const chain = {
        incrby(key: string, by: number) {
          result = Number(live(key)?.value ?? 0) + by;
          mocks.store.set(key, { value: String(result), expiresAt: Date.now() + 86_400_000 * 2 });
          return chain;
        },
        expire: () => chain,
        exec: async () => [[null, result]],
      };
      return chain;
    },
  };
}

vi.mock('../_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: () => (mocks.hasRedis ? fakeRedis() : null),
  getClientIP: () => '203.0.113.1',
}));

vi.mock('../_lib/blobStore.js', () => ({
  firstBlobUrlUnder: async (prefix: string) =>
    [...mocks.blobs.entries()].find(([path]) => path.startsWith(prefix))?.[1] ?? null,
  putContentAddressed: async (path: string) => {
    const url = `https://blob.example/${path}`;
    mocks.blobs.set(path, url);
    return url;
  },
}));

vi.mock('../_lib/binFiles/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof BinFiles>();
  mocks.makeBinFile.mockImplementation(actual.makeBinFile);
  mocks.makeBaseplateFile.mockImplementation(actual.makeBaseplateFile);
  mocks.makeLayoutFile.mockImplementation(actual.makeLayoutFile);
  return {
    ...actual,
    makeBinFile: mocks.makeBinFile,
    makeBaseplateFile: mocks.makeBaseplateFile,
    makeLayoutFile: mocks.makeLayoutFile,
  };
});

import handler from './[id].js';
import { LAYOUT_FILE_BIN_FILES_MAX } from '../../src/shared/plan/layoutPrintFiles.js';
import { BIN_FILES_LINK_TTL_SECONDS, createBinFilesLink } from '../_lib/binFilesLink.js';

// The design as the design_bin tool gives it, which a later task links to.
const designed = await runDesignBin(
  {
    name: 'Magnet bin',
    set: [
      { path: 'width', value: 2 },
      { path: 'depth', value: 3 },
      { path: 'height', value: 6 },
      { path: 'base.style', value: 'magnet' },
    ],
  },
  { origin: 'https://example.test' }
);
if (designed.isError || designed.design === undefined) throw new Error(designed.content);
const MAGNET_BIN: Record<string, unknown> = designed.design.params;

const designFile = (params: object, name = 'Magnet bin') => ({
  type: 'gridfinity-bin-design',
  version: '1.0',
  name,
  params,
});

function createResponse() {
  const res = {
    _status: 0,
    _body: null as unknown,
    _location: null as string | null,
    status(code: number) {
      res._status = code;
      return res;
    },
    json(body: unknown) {
      res._body = body;
      return res;
    },
    redirect(code: number, url: string) {
      res._status = code;
      res._location = url;
      return res;
    },
    setHeader() {
      return res;
    },
    end() {
      return res;
    },
  };
  return res;
}

async function get(link: string) {
  const id = link.slice(link.lastIndexOf('/') + 1);
  const res = createResponse();
  await handler(
    { method: 'GET', query: { id }, headers: {} } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return res;
}

const GENERATION = 120_000;

/** A layout file of `count` bins in a row, each with its own design. */
function layoutWithDesigns(count: number): Record<string, unknown> {
  const ids = Array.from({ length: count }, (_, i) => `d${i}`);
  return {
    version: '1.0',
    name: 'Bit drawer',
    drawer: { width: count + 1, depth: 1, height: 6 },
    printBedSize: 256,
    gridUnitMm: 42,
    heightUnitMm: 7,
    categories: [{ id: 'cat', name: 'Bits', color: '#3b82f6' }],
    layers: [{ id: 'base', name: 'Base', height: 3 }],
    bins: ids.map((id, x) => ({
      id: `b${x}`,
      layerId: 'base',
      x,
      y: 0,
      width: 1,
      depth: 1,
      height: 3,
      category: 'cat',
      notes: '',
      linkedDesignId: id,
    })),
    linkedDesigns: ids.map((id) => ({ id, name: `Cup ${id}`, params: MAGNET_BIN })),
  };
}

describe('GET /api/bin-files/:id', () => {
  beforeEach(() => {
    vi.stubEnv('BIN_FILES_ENABLED', 'true');
    vi.stubEnv('BIN_FILES_DAILY_CAP', '');
    mocks.store.clear();
    mocks.blobs.clear();
    mocks.hasRedis = true;
    mocks.checkRateLimit.mockReset();
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.makeBinFile.mockClear();
    mocks.makeBaseplateFile.mockClear();
    mocks.makeLayoutFile.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it(
    'makes a 3MF once, redirects every GET to it, and expires after 24 hours',
    async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const link = await createBinFilesLink(designFile(MAGNET_BIN), '3mf');
      expect(link).toMatch(/\/api\/bin-files\/[0-9a-f-]{36}$/);
      const [key] = [...mocks.store.keys()];
      expect(mocks.store.get(key)?.expiresAt).toBe(Date.now() + BIN_FILES_LINK_TTL_SECONDS * 1000);

      const first = await get(link);
      expect(first._status).toBe(302);
      expect(first._location).toMatch(
        /^https:\/\/blob\.example\/bin-files\/[0-9a-f]{64}\/.+\.3mf$/
      );
      expect(mocks.makeBinFile).toHaveBeenCalledTimes(1);
      expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'binFiles.make');

      const second = await get(link);
      expect(second._status).toBe(302);
      expect(second._location).toBe(first._location);
      expect(mocks.makeBinFile).toHaveBeenCalledTimes(1);

      vi.setSystemTime(Date.now() + BIN_FILES_LINK_TTL_SECONDS * 1000 + 1);
      expect((await get(link))._status).toBe(410);
    },
    GENERATION
  );

  it('answers 410 for an unknown id', async () => {
    const res = await get('/api/bin-files/6f1c2a3b-4d5e-4f60-8a1b-2c3d4e5f6a7b');
    expect(res._status).toBe(410);
    expect((await get('/api/bin-files/not-a-uuid'))._status).toBe(410);
  });

  it('answers 503 unless BIN_FILES_ENABLED is true', async () => {
    const link = await createBinFilesLink(designFile(MAGNET_BIN), 'stl');
    vi.stubEnv('BIN_FILES_ENABLED', 'yes');
    expect((await get(link))._status).toBe(503);
    vi.stubEnv('BIN_FILES_ENABLED', '');
    expect((await get(link))._status).toBe(503);
    expect(mocks.makeBinFile).not.toHaveBeenCalled();
  });

  it('answers 422 with the reason for a design with an STL imprint', async () => {
    const params = { ...MAGNET_BIN, cutouts: [{ id: 'm1', shape: 'mesh', meshId: 'a' }] };
    const res = await get(await createBinFilesLink(designFile(params), 'stl'));
    expect(res._status).toBe(422);
    expect((res._body as { error: string }).error).toMatch(/STL imprint/);
    expect(mocks.makeBinFile).not.toHaveBeenCalled();
  });

  it('answers 422 with the reason for a design that fails the designer rules', async () => {
    const res = await get(await createBinFilesLink(designFile({ ...MAGNET_BIN, width: 0 }), 'stl'));
    expect(res._status).toBe(422);
    expect((res._body as { error: string }).error).not.toBe('');
    expect(mocks.makeBinFile).not.toHaveBeenCalled();
  });

  it(
    'makes the baseplate of a layout from baseplate_setup',
    async () => {
      let layout = '';
      const setup = await runBaseplateSetup(
        { grid: { width: 3, depth: 2 }, set: [], exportFormat: 'stl' },
        {
          origin: 'https://example.test',
          printFileLink: async (file) => {
            layout = file;
            return 'https://example.test/api/bin-files/1';
          },
        }
      );
      expect(setup.isError, setup.content).toBe(false);
      const res = await get(await createBinFilesLink(layout, 'stl', 'baseplate'));
      expect(res._status).toBe(302);
      expect(res._location).toMatch(/\/gridfinity-baseplate-3x2.*\.stl$/);
      expect(mocks.makeBaseplateFile).toHaveBeenCalledTimes(1);
      expect(mocks.makeBinFile).not.toHaveBeenCalled();
    },
    GENERATION
  );

  it(
    'makes the ZIP of a layout file with its designs',
    async () => {
      const layout = layoutWithDesigns(1);
      const res = await get(await createBinFilesLink(layout, 'stl', 'layout'));
      expect(res._status).toBe(302);
      expect(res._location).toMatch(/\/Bit-drawer\.zip$/);
      expect(mocks.makeLayoutFile).toHaveBeenCalledTimes(1);
      expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'binFiles.makeLayout');
    },
    GENERATION
  );

  it('answers 422 for a layout whose export makes more bin files than one link makes', async () => {
    const res = await get(
      await createBinFilesLink(layoutWithDesigns(LAYOUT_FILE_BIN_FILES_MAX + 1), 'stl', 'layout')
    );
    expect(res._status).toBe(422);
    expect(JSON.stringify(res._body)).toContain(`makes ${LAYOUT_FILE_BIN_FILES_MAX} at most`);
    expect(mocks.makeLayoutFile).not.toHaveBeenCalled();
  });

  it('charges the daily cap once for each design of a layout and once for its baseplate', async () => {
    vi.stubEnv('BIN_FILES_DAILY_CAP', '4');
    const day = new Date().toISOString().slice(0, 10);
    mocks.store.set(`binFiles:made:${day}`, { value: '2', expiresAt: Date.now() + 60_000 });
    const res = await get(await createBinFilesLink(layoutWithDesigns(2), 'stl', 'layout'));
    expect(res._status).toBe(429);
    expect(mocks.store.get(`binFiles:made:${day}`)?.value).toBe('5');
    expect(mocks.makeLayoutFile).not.toHaveBeenCalled();
  });

  it('answers 422 with the reason for a layout that the app does not import', async () => {
    const res = await get(await createBinFilesLink({ name: 'No drawer' }, 'stl', 'baseplate'));
    expect(res._status).toBe(422);
    expect((res._body as { error: string }).error).toMatch(/Missing version/);
    expect(mocks.makeBaseplateFile).not.toHaveBeenCalled();
  });

  it('answers 429 over the rate limit, and makes no file', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const res = await get(await createBinFilesLink(designFile(MAGNET_BIN), 'stl'));
    expect(res._status).toBe(429);
    expect(mocks.makeBinFile).not.toHaveBeenCalled();
  });

  it('answers 429 over the daily cap, and makes no file', async () => {
    vi.stubEnv('BIN_FILES_DAILY_CAP', '2');
    const day = new Date().toISOString().slice(0, 10);
    mocks.store.set(`binFiles:made:${day}`, { value: '2', expiresAt: Date.now() + 60_000 });
    const res = await get(await createBinFilesLink(designFile(MAGNET_BIN), 'stl'));
    expect(res._status).toBe(429);
    expect(mocks.makeBinFile).not.toHaveBeenCalled();
  });

  it('counts a redirect to a file that exists for neither the rate limit nor the cap', async () => {
    vi.stubEnv('BIN_FILES_DAILY_CAP', '1');
    const day = new Date().toISOString().slice(0, 10);
    mocks.store.set(`binFiles:made:${day}`, { value: '5', expiresAt: Date.now() + 60_000 });
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const link = await createBinFilesLink(designFile(MAGNET_BIN), 'stl');
    // Another link to the same design and format made the file earlier.
    const { binFilesFolder, parseBinFilesLinkRecord } = await import('../_lib/binFilesLink.js');
    const { BIN_FILES_APP_VERSION } = await import('../_lib/binFiles/index.js');
    const record = parseBinFilesLinkRecord([...mocks.store.values()].at(-1)?.value ?? '');
    if (record === null) throw new Error('no link record');
    mocks.blobs.set(
      `${binFilesFolder(record, BIN_FILES_APP_VERSION)}bin.stl`,
      'https://blob.example/cached.stl'
    );

    const res = await get(link);
    expect(res._status).toBe(302);
    expect(res._location).toBe('https://blob.example/cached.stl');
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
    expect(mocks.store.get(`binFiles:made:${day}`)?.value).toBe('5');
  });

  it('makes one file for simultaneous GETs, and charges the limits once', async () => {
    let release = (): void => undefined;
    mocks.makeBinFile.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { data: new Uint8Array([1]), fileName: 'bin.stl', contentType: 'model/stl' };
    });
    const link = await createBinFilesLink(designFile(MAGNET_BIN), 'stl');

    const first = get(link);
    await vi.waitFor(() => expect(mocks.makeBinFile).toHaveBeenCalledTimes(1));
    const second = get(link);
    await new Promise((resolve) => setTimeout(resolve, 50));
    release();

    const [a, b] = await Promise.all([first, second]);
    expect(a._status).toBe(302);
    expect(b._status).toBe(302);
    expect(b._location).toBe(a._location);
    expect(mocks.makeBinFile).toHaveBeenCalledTimes(1);
    expect(mocks.checkRateLimit).toHaveBeenCalledTimes(1);
    expect([...mocks.store.keys()].some((key) => key.startsWith('binFiles:making:'))).toBe(false);
  });

  it('fails closed in production without Redis', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    const link = await createBinFilesLink(designFile(MAGNET_BIN), 'stl');
    mocks.hasRedis = false;
    expect((await get(link))._status).toBe(503);
  });

  it('sends a file that needed a second try, and logs the crash', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.makeBinFile.mockResolvedValueOnce({
      data: new Uint8Array(4),
      fileName: 'bin.stl',
      contentType: 'model/stl',
      trap: 'RuntimeError: memory access out of bounds',
    });
    const res = await get(await createBinFilesLink(designFile(MAGNET_BIN), 'stl'));
    expect(res._status).toBe(302);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('memory access out of bounds')
    );
  });

  it('answers 422 with the color limit of a 3MF file, and logs no error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    error.mockClear();
    mocks.makeLayoutFile.mockRejectedValueOnce(new TooManyColorsError('18 colors'));
    const res = await get(await createBinFilesLink(layoutWithDesigns(1), '3mf', 'layout'));
    expect(res._status).toBe(422);
    expect((res._body as { error: string }).error).toMatch(/up to 16 colors/);
    expect(error).not.toHaveBeenCalled();
    expect(mocks.blobs.size).toBe(0);
  });

  it('gives the color limit again without a second charge or a second build', async () => {
    mocks.makeLayoutFile.mockRejectedValueOnce(new TooManyColorsError('18 colors'));
    const layout = layoutWithDesigns(1);
    const first = await get(await createBinFilesLink(layout, '3mf', 'layout'));
    const day = new Date().toISOString().slice(0, 10);
    expect(mocks.store.get(`binFiles:made:${day}`)?.value).toBe('2');

    const again = await get(await createBinFilesLink(layout, '3mf', 'layout'));
    expect(again._status).toBe(422);
    expect(again._body).toEqual(first._body);
    expect(mocks.makeLayoutFile).toHaveBeenCalledTimes(1);
    expect(mocks.checkRateLimit).toHaveBeenCalledTimes(1);
    expect(mocks.store.get(`binFiles:made:${day}`)?.value).toBe('2');
    expect([...mocks.store.keys()].some((key) => key.startsWith('binFiles:making:'))).toBe(false);
  });

  it('answers 500 and logs a generation error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.makeBinFile.mockRejectedValueOnce(new Error('kernel failed'));
    const res = await get(await createBinFilesLink(designFile(MAGNET_BIN), 'stl'));
    expect(res._status).toBe(500);
    expect(error).toHaveBeenCalled();
    expect(mocks.blobs.size).toBe(0);
  });
});
