/**
 * Tests for /api/sync/settings/[id]. The LWW and tombstone rules are the
 * shared resource handler's; this covers the settings payload and the kill switch.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createSyncRedis } from '../../_lib/testing/syncRedis.js';

const blobStore = new Map<string, unknown>();

const mockRedis = createSyncRedis();

vi.mock('../../_lib/rateLimit', () => ({
  getRedis: () => mockRedis,
  getClientIP: () => '127.0.0.1',
  checkRateLimit: vi.fn(async () => ({
    allowed: true,
    remaining: 100,
    resetAt: Date.now() + 60_000,
  })),
}));

vi.mock('../../_lib/session', () => ({
  requireSession: vi.fn(async () => ({
    userId: 'user-1',
    provider: 'google',
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000,
  })),
}));

vi.mock('../../_lib/blobStore', () => ({
  putJson: vi.fn(async (path: string, value: unknown) => {
    blobStore.set(path, JSON.parse(JSON.stringify(value)));
    return { url: `https://blob/${path}` };
  }),
  getTaggedJson: vi.fn(async (path: string) => {
    const value = blobStore.get(path);
    return value === undefined ? null : { value, tagMatches: true, uploadedAt: Date.now() };
  }),
  holdsJson: vi.fn(async () => false),
  deleteBlob: vi.fn(async (path: string) => {
    blobStore.delete(path);
  }),
  headBlob: vi.fn(async () => null),
}));

interface MockRes {
  _status: number;
  _body: unknown;
  _ended: boolean;
  status(code: number): MockRes;
  json(body: unknown): MockRes;
  end(): MockRes;
  setHeader(): MockRes;
}

function makeRes(): MockRes {
  return {
    _status: 0,
    _body: null,
    _ended: false,
    status(code) {
      this._status = code;
      return this;
    },
    json(body) {
      this._body = body;
      return this;
    },
    end() {
      this._ended = true;
      return this;
    },
    setHeader() {
      return this;
    },
  };
}

function makeReq(opts: { method?: string; id?: string; body?: unknown }): VercelRequest {
  return {
    method: opts.method ?? 'GET',
    query: { id: opts.id ?? DEFAULT_ID },
    body: opts.body,
    headers: { 'sec-fetch-site': 'same-origin', 'x-requested-with': 'gflt' },
  } as unknown as VercelRequest;
}

const DEFAULT_ID = 'print';

beforeEach(() => {
  vi.stubEnv('SETTINGS_SYNC_ENABLED', 'true');
  mockRedis.reset();
  blobStore.clear();
  vi.clearAllMocks();
});

async function send(method: string, body?: unknown, id?: string): Promise<MockRes> {
  const { default: handler } = await import('./[id]');
  const res = makeRes();
  await handler(makeReq({ method, id, body }), res as unknown as VercelResponse);
  return res;
}

const settings = (overrides: Record<string, unknown> = {}) => ({
  printSettings: {
    filamentCostPerKg: 25,
    layerHeightMm: 0.2,
    infillPercent: 15,
    nozzleSizeMm: 0.6,
    maxPrintHeightMm: 250,
  },
  splitMode: 'gridLines',
  defaultPrintBedSize: 256,
  defaultPrintBedDepth: null,
  ...overrides,
});

describe('PUT', () => {
  it('stores the print settings, split mode and bed defaults', async () => {
    const res = await send('PUT', { settings: settings(), modifiedAt: 1000 });
    expect(res._status).toBe(200);
    const stored = blobStore.get('users/user-1/settings/print.json') as { settings: unknown };
    expect(stored.settings).toEqual(settings());
  });

  it('drops keys it does not sync, so a newer client can still sync the rest', async () => {
    const res = await send('PUT', {
      settings: settings({ theme: 'light', exportUrlHeaderValue: 'secret' }),
      modifiedAt: 1000,
    });
    expect(res._status).toBe(200);
    const stored = blobStore.get('users/user-1/settings/print.json') as {
      settings: Record<string, unknown>;
    };
    expect(stored.settings).not.toHaveProperty('theme');
    expect(stored.settings).not.toHaveProperty('exportUrlHeaderValue');
  });

  it('keeps a partial payload partial', async () => {
    const res = await send('PUT', { settings: { splitMode: 'equal' }, modifiedAt: 1000 });
    expect(res._status).toBe(200);
    const stored = blobStore.get('users/user-1/settings/print.json') as { settings: unknown };
    expect(stored.settings).toEqual({ splitMode: 'equal' });
  });

  it('refuses a value out of range or of the wrong kind', async () => {
    const bad = [
      settings({ splitMode: 'halves' }),
      settings({ defaultPrintBedSize: 10 }),
      settings({ defaultPrintBedDepth: Number.NaN }),
      settings({ printSettings: { nozzleSizeMm: 4 } }),
      settings({ printSettings: { infillPercent: '15' } }),
      settings({ printSettings: [] }),
      'print',
    ];
    for (const payload of bad) {
      expect((await send('PUT', { settings: payload, modifiedAt: 1 }))._status).toBe(400);
    }
  });

  it('stores the currency, or null for the region, and a cost per kg in yen', async () => {
    for (const [at, currency] of [
      [1, 'JPY'],
      [2, null],
    ] as const) {
      const print = { ...settings().printSettings, filamentCostPerKg: 3200, currency };
      const res = await send('PUT', {
        settings: settings({ printSettings: print }),
        modifiedAt: at,
      });
      expect(res._status).toBe(200);
      const stored = blobStore.get('users/user-1/settings/print.json') as {
        settings: { printSettings: unknown };
      };
      expect(stored.settings.printSettings).toEqual(print);
    }
  });

  it('stores no price as null, and a price in rial', async () => {
    for (const [at, cost] of [
      [1, null],
      [2, 39_000_000],
    ] as const) {
      const print = { ...settings().printSettings, filamentCostPerKg: cost, currency: null };
      const res = await send('PUT', {
        settings: settings({ printSettings: print }),
        modifiedAt: at,
      });
      expect(res._status).toBe(200);
      const stored = blobStore.get('users/user-1/settings/print.json') as {
        settings: { printSettings: { filamentCostPerKg: number | null } };
      };
      expect(stored.settings.printSettings.filamentCostPerKg).toBe(cost);
    }
  });

  it('refuses a currency that is not a code', async () => {
    for (const currency of ['eur', 'EURO', 978, {}]) {
      const payload = settings({ printSettings: { currency } });
      expect((await send('PUT', { settings: payload, modifiedAt: 1 }))._status).toBe(400);
    }
  });

  it('accepts only the groups it knows', async () => {
    const res = await send('PUT', { settings: settings(), modifiedAt: 1000 }, 'theme');
    expect(res._status).toBe(400);
  });

  it('refuses a write older than the stored one, and returns what it holds', async () => {
    await send('PUT', { settings: settings(), modifiedAt: 2000 });
    const res = await send('PUT', { settings: settings({ splitMode: 'equal' }), modifiedAt: 1000 });
    expect(res._status).toBe(409);
    expect((res._body as { stored: { settings: unknown } }).stored.settings).toEqual(settings());
  });
});

describe('kill switch', () => {
  it('answers 503 while SETTINGS_SYNC_ENABLED is unset', async () => {
    vi.stubEnv('SETTINGS_SYNC_ENABLED', '');
    const res = await send('PUT', { settings: settings(), modifiedAt: 1000 });
    expect(res._status).toBe(503);
  });
});
