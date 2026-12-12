import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import type { VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHOTO_SCAN_LIMITS } from '../agent/index.js';
import { ASSISTANT_SCAN_PHOTOS, ASSISTANT_SCAN_TTL_SECONDS } from '../scanSession.js';
import { traceTokenValid } from '../traceToken.js';

const store = vi.hoisted(() => ({
  values: new Map<string, string>(),
  lists: new Map<string, string[]>(),
  ttls: new Map<string, number>(),
  on: true,
  limited: [] as string[],
}));

function incr(key: string, by = 1): number {
  const count = Number(store.values.get(key) ?? 0) + by;
  store.values.set(key, String(count));
  return count;
}

function fakeRedis() {
  const results: [null, unknown][] = [];
  const chain = {
    incrby(key: string, by: number) {
      results.push([null, incr(key, by)]);
      return chain;
    },
    expire(key: string, seconds: number) {
      store.ttls.set(key, seconds);
      results.push([null, 1]);
      return chain;
    },
    zadd: () => chain,
    zremrangebyrank: () => chain,
    exec: async () => results.splice(0),
  };
  return {
    set: async (key: string, value: string, mode?: string, seconds?: number, only?: string) => {
      if (only === 'NX' && store.values.has(key)) return null;
      store.values.set(key, value);
      if (mode === 'EX' && seconds !== undefined) store.ttls.set(key, seconds);
      return 'OK';
    },
    incr: async (key: string) => incr(key),
    get: async (key: string) => store.values.get(key) ?? null,
    ttl: async (key: string) => (store.values.has(key) ? (store.ttls.get(key) ?? -1) : -2),
    pttl: async (key: string) => (store.values.has(key) ? (store.ttls.get(key) ?? -1) * 1000 : -2),
    // The append script of assistantScan.ts, which the integration suite runs on a real Redis.
    eval: async (
      _lua: string,
      _keys: number,
      scan: string,
      list: string,
      photo: string,
      most: number
    ) => {
      if (!store.values.has(scan)) return -1;
      const photos = store.lists.get(list) ?? [];
      if (photos.length >= most) return 0;
      store.lists.set(list, [...photos, photo]);
      store.ttls.set(list, store.ttls.get(scan) ?? -1);
      return photos.length + 1;
    },
    lrange: async (key: string, from: number, to: number) =>
      (store.lists.get(key) ?? []).slice(from, to + 1),
    zrevrange: async () => [],
    multi: () => chain,
  };
}

vi.mock('../rateLimit.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  checkRateLimit: async (_address: string, bucket: string) => ({
    allowed: !store.limited.includes(bucket),
    retryAfterSeconds: 60,
  }),
  getClientIP: () => '203.0.113.1',
  getRedis: () => (store.on ? fakeRedis() : null),
}));

const { createMcpServer } = await import('./server.js');
const { default: uploadHandler } = await import('../../scan-session/[token].js');

async function connect(): Promise<Client> {
  const server = createMcpServer('https://example.test', 'test');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

/** Sends one photo as the scan page does. */
async function send(scan: string, svg: string): Promise<number> {
  let status = 0;
  const res = {
    status(code: number) {
      status = code;
      return res;
    },
    json: () => res,
    setHeader: () => res,
    end: () => res,
  };
  await uploadHandler(
    {
      method: 'POST',
      query: { token: scan },
      headers: {},
      body: { svg, seq: Date.now() },
    } as never,
    res as unknown as VercelResponse
  );
  return status;
}

type Parts = { type: string; text?: string; mimeType?: string }[];

const WRENCH =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 24" data-scan-units="mm"><path d="M0 0 L120 0 L120 24 L0 24 Z"/><path d="M130 0 L150 0 L150 90 L130 90 Z"/></svg>';

describe('photo scan tools', () => {
  beforeEach(() => {
    store.values.clear();
    store.lists.clear();
    store.ttls.clear();
    store.on = true;
    store.limited = [];
    vi.stubEnv('MCP_PHOTO_TRACE_ENABLED', 'true');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keep the numbers of the server and of the tool text equal', () => {
    expect(ASSISTANT_SCAN_PHOTOS).toBe(PHOTO_SCAN_LIMITS.PHOTOS);
    expect(ASSISTANT_SCAN_TTL_SECONDS).toBe(PHOTO_SCAN_LIMITS.MINUTES * 60);
  });

  it('are off the server, and design_bin names no trace, while the switch is not true', async () => {
    vi.stubEnv('MCP_PHOTO_TRACE_ENABLED', '');
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    const names = tools.map((tool) => tool.name);
    expect(names).not.toContain('start_photo_scan');
    expect(names).not.toContain('read_photo_scan');
    expect(tools.find((tool) => tool.name === 'design_bin')?.description).not.toContain(
      'read_photo_scan'
    );
  });

  it('open a scan, read the photos that its page sends, and cut a pocket from a trace', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.find((tool) => tool.name === 'design_bin')?.description).toContain(
      'read_photo_scan'
    );

    const opened = await client.callTool({ name: 'start_photo_scan', arguments: {} });
    const { scan, link, expiresInMinutes } = opened.structuredContent as {
      scan: string;
      link: string;
      expiresInMinutes: number;
    };
    expect(link).toBe(`https://example.test/scan/${scan}?for=assistant`);
    expect(expiresInMinutes).toBe(30);
    expect((opened.content as Parts).some((part) => part.mimeType === 'image/png')).toBe(true);
    expect(JSON.parse(store.values.get(`scan:session:${scan}`) ?? '')).toMatchObject({
      assistant: true,
    });
    expect(store.ttls.get(`scan:session:${scan}`)).toBe(ASSISTANT_SCAN_TTL_SECONDS);

    const waiting = await client.callTool({ name: 'read_photo_scan', arguments: { scan } });
    expect(waiting.isError).toBeFalsy();
    expect((waiting.content as Parts)[0].text).toContain('The page sent no photo yet');

    expect(await send(scan, WRENCH)).toBe(200);
    expect(await send(scan, WRENCH)).toBe(200);
    const read = await client.callTool({ name: 'read_photo_scan', arguments: { scan } });
    const data = read.structuredContent as {
      photos: { id: string; tools: { trace: string; long: number }[] }[];
    };
    expect(data.photos.map((photo) => photo.id)).toEqual(['p1', 'p2']);
    expect(data.photos[0].tools.map((tool) => tool.long)).toEqual([120, 90]);
    expect((read.content as Parts).filter((part) => part.type === 'image')).toHaveLength(2);

    const designed = await client.callTool({
      name: 'design_bin',
      arguments: {
        name: 'Wrench',
        set: [
          { path: 'width', value: 4 },
          { path: 'height', value: 6 },
        ],
        pockets: [
          {
            path: 'new.1',
            value: { shape: 'path', x: 10, y: 10, trace: data.photos[1].tools[0].trace },
          },
        ],
      },
    });
    expect(designed.isError).toBeFalsy();
    expect(designed.structuredContent).toMatchObject({ floor: { added: 1, total: 1 } });
    await client.close();
  });

  it('refuse a scan that is gone or that no assistant opened', async () => {
    const desktop = '9b2f4c1e-0d3a-4e5f-8a6b-7c8d9e0f1a2b';
    store.values.set(`scan:session:${desktop}`, JSON.stringify({ status: 'pending' }));
    const client = await connect();
    for (const scan of [desktop, '3f2504e0-4f89-41d3-9a0c-0305e82c3301']) {
      const read = await client.callTool({ name: 'read_photo_scan', arguments: { scan } });
      expect(read.isError).toBe(true);
      expect((read.content as Parts)[0].text).toContain('No open photo scan has that id');
    }
    await client.close();
  });

  it('say that scans are not available while the store is down', async () => {
    store.on = false;
    const client = await connect();
    const opened = await client.callTool({ name: 'start_photo_scan', arguments: {} });
    expect(opened.isError).toBe(true);
    expect((opened.content as Parts)[0].text).toContain('not available now');
    await client.close();
  });

  describe('start_photo_upload', () => {
    const SERVICE = 'https://trace.example';
    const SECRET = 'trace-secret';
    const warm = vi.fn(async () => new Response(null, { status: 204 }));

    beforeEach(() => {
      vi.stubEnv('TRACE_SERVER_ENABLED', 'true');
      vi.stubEnv('TRACE_SERVER_URL', `${SERVICE}/`);
      vi.stubEnv('TRACE_TOKEN_SECRET', SECRET);
      vi.stubGlobal('fetch', warm);
      warm.mockClear();
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    async function openScan(client: Client): Promise<string> {
      const opened = await client.callTool({ name: 'start_photo_scan', arguments: {} });
      return (opened.structuredContent as { scan: string }).scan;
    }

    const upload = (client: Client, scan: string) =>
      client.callTool({ name: 'start_photo_upload', arguments: { scan } });

    it('is on the server only while photo scans and the trace service are both on', async () => {
      const listed = async () => {
        const client = await connect();
        const { tools } = await client.listTools();
        await client.close();
        return tools.some((tool) => tool.name === 'start_photo_upload');
      };
      expect(await listed()).toBe(true);
      vi.stubEnv('TRACE_SERVER_ENABLED', '');
      expect(await listed()).toBe(false);
      vi.stubEnv('TRACE_SERVER_ENABLED', 'true');
      vi.stubEnv('MCP_PHOTO_TRACE_ENABLED', '');
      expect(await listed()).toBe(false);
    });

    it('gives a command that sends one photo to the trace service, with a token for that scan', async () => {
      const client = await connect();
      const scan = await openScan(client);
      const given = await upload(client, scan);
      await client.close();

      expect(given.isError).toBeFalsy();
      const data = given.structuredContent as {
        url: string;
        token: string;
        command: string;
        expiresInSeconds: number;
      };
      expect(data.url).toBe(`${SERVICE}/photo`);
      expect(data.expiresInSeconds).toBe(600);
      expect(traceTokenValid(SECRET, data.token, Math.floor(Date.now() / 1000))).toBe(true);
      const claims = JSON.parse(Buffer.from(data.token.split('.')[1], 'base64url').toString()) as {
        scan?: string;
      };
      expect(claims.scan).toBe(scan);
      expect(data.command).toBe(
        `curl -sS -o scan-photo.jpg -w '%{http_code}\\n' -H 'Authorization: Bearer ${data.token}' -F 'photo=@PHOTO' ${SERVICE}/photo`
      );
      expect((given.content as Parts)[0].text).toContain(data.command);
      expect(warm).toHaveBeenCalledWith(
        `${SERVICE}/warm`,
        expect.objectContaining({
          headers: { Authorization: `Bearer ${data.token}` },
        })
      );
    });

    // Modal's proxy answers a cold start with JSON too: {"error":"no upstreams available"}.
    it('tells the agent which answers of 503 to send again', async () => {
      const client = await connect();
      const scan = await openScan(client);
      const given = await upload(client, scan);
      await client.close();

      const text = (given.content as Parts)[0].text;
      expect(text).toContain('no upstreams available');
      expect(text).toContain('try again later');
      expect(text).not.toContain('not JSON');
    });

    it('gives no token while tracing is paused or the service refused photos, and says why', async () => {
      const client = await connect();
      const scan = await openScan(client);
      vi.stubEnv('TRACE_PAUSED_UNTIL', '2099-01-01');
      const paused = await upload(client, scan);
      expect(paused.isError).toBe(true);
      expect((paused.content as Parts)[0].text).toContain('paused until 2099-01-01');

      vi.stubEnv('TRACE_PAUSED_UNTIL', '');
      store.values.set('trace:down', '404');
      store.ttls.set('trace:down', 300);
      const down = await upload(client, scan);
      await client.close();
      expect(down.isError).toBe(true);
      expect((down.content as Parts)[0].text).toContain('does not answer now');
      expect(warm).not.toHaveBeenCalled();
    });

    it('refuses a scan that is not open, and a scan that holds all its photos', async () => {
      const client = await connect();
      const gone = await upload(client, '3f2504e0-4f89-41d3-9a0c-0305e82c3301');
      expect(gone.isError).toBe(true);
      expect((gone.content as Parts)[0].text).toContain('No open photo scan has that id');

      const scan = await openScan(client);
      for (let i = 0; i < ASSISTANT_SCAN_PHOTOS; i++) expect(await send(scan, WRENCH)).toBe(200);
      const full = await upload(client, scan);
      await client.close();
      expect(full.isError).toBe(true);
      expect((full.content as Parts)[0].text).toContain('the most that it takes');
      expect(warm).not.toHaveBeenCalled();
    });

    it('gives one scan two tokens for each photo that it holds, and no more', async () => {
      const client = await connect();
      const scan = await openScan(client);
      for (let i = 0; i < ASSISTANT_SCAN_PHOTOS * 2; i++) {
        expect((await upload(client, scan)).isError).toBeFalsy();
      }
      const more = await upload(client, scan);
      await client.close();
      expect(more.isError).toBe(true);
      expect((more.content as Parts)[0].text).toContain('upload commands');
      expect(store.ttls.get(`scan:session:${scan}:uploads`)).toBe(ASSISTANT_SCAN_TTL_SECONDS);
    });

    it('gives assistants half of the traces of a day, so the app keeps the rest', async () => {
      vi.stubEnv('TRACE_DAILY_CAP', '2');
      const client = await connect();
      const scan = await openScan(client);
      expect((await upload(client, scan)).isError).toBeFalsy();
      const busy = await upload(client, scan);
      await client.close();
      expect(busy.isError).toBe(true);
      expect((busy.content as Parts)[0].text).toContain('today');
      const day = new Date().toISOString().slice(0, 10);
      expect(store.values.get(`trace:tokens:${day}`)).toBe('1');
    });

    it('holds each address to the limit of trace tokens that the app has', async () => {
      store.limited = ['trace.token'];
      const client = await connect();
      const scan = await openScan(client);
      const held = await upload(client, scan);
      await client.close();
      expect(held.isError).toBe(true);
      expect((held.content as Parts)[0].text).toContain('Too many');
      expect(warm).not.toHaveBeenCalled();
    });
  });
});
