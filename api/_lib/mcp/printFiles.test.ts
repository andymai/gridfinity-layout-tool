import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBinFilesLinkRecord } from '../binFilesLink.js';

const mocks = vi.hoisted(() => ({
  store: new Map<string, string>(),
  hasRedis: true,
  warn: vi.fn(),
}));

vi.mock('../rateLimit.js', () => ({
  getRedis: () =>
    mocks.hasRedis
      ? {
          set: async (key: string, value: string) => {
            mocks.store.set(key, value);
            return 'OK';
          },
        }
      : null,
}));

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: mocks.warn, error: vi.fn() },
}));

import { printFileLink } from './printFiles.js';
import { createMcpServer } from './server.js';
import { DEFAULT_BIN_PARAMS } from '../../../src/features/bin-designer/constants/defaults.js';

const FILE = JSON.stringify({
  type: 'gridfinity-bin-design',
  version: '1.0',
  name: 'Tray',
  params: { width: 2 },
});
const LINK = /\/api\/bin-files\/[0-9a-f-]{36}$/;
const LAYOUT_FILE = {
  version: '1.0',
  name: 'Bit drawer',
  drawer: { width: 3, depth: 2, height: 6 },
  printBedSize: 256,
  gridUnitMm: 42,
  heightUnitMm: 7,
  categories: [{ id: 'cat', name: 'Bits', color: '#3b82f6' }],
  layers: [{ id: 'base', name: 'Base', height: 3 }],
  bins: [
    {
      id: 'a',
      layerId: 'base',
      x: 0,
      y: 0,
      width: 1,
      depth: 1,
      height: 3,
      category: 'cat',
      notes: '',
      label: 'PH2',
      linkedDesignId: 'd1',
    },
  ],
  linkedDesigns: [
    { id: 'd1', name: 'Cup', params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3 } },
  ],
};

async function callTool(name: string, args: Record<string, unknown>) {
  const server = createMcpServer('https://example.test', 'test');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  return result;
}
const callDesignBin = (args: Record<string, unknown>) => callTool('design_bin', args);

describe('printFileLink', () => {
  beforeEach(() => {
    mocks.store.clear();
    mocks.hasRedis = true;
    mocks.warn.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('makes no link while the print files are off', async () => {
    vi.stubEnv('BIN_FILES_ENABLED', '');
    expect(await printFileLink(FILE, 'stl', 'bin')).toBeNull();
    expect(mocks.store.size).toBe(0);
  });

  it('stores the design file and the format behind a bin-files link', async () => {
    vi.stubEnv('BIN_FILES_ENABLED', 'true');
    expect(await printFileLink(FILE, 'step', 'bin')).toMatch(LINK);
    const [stored] = [...mocks.store.values()];
    expect(parseBinFilesLinkRecord(stored ?? '')).toEqual({
      design: FILE,
      format: 'step',
      kind: 'bin',
    });
  });

  it('gives null and logs the cause when the link cannot be stored', async () => {
    vi.stubEnv('BIN_FILES_ENABLED', 'true');
    mocks.hasRedis = false;
    expect(await printFileLink(FILE, '3mf', 'bin')).toBeNull();
    expect(mocks.warn).toHaveBeenCalledWith('MCP print file link not made', expect.anything());
  });

  it('gives design_bin a download link for a design that the bin-files endpoint makes', async () => {
    vi.stubEnv('BIN_FILES_ENABLED', 'true');
    const result = await callDesignBin({
      name: 'Tray',
      set: [{ path: 'width', value: 3 }],
      exportFormat: '3mf',
    });
    const data = result.structuredContent as { fileLink?: string; exportLink?: string };
    expect(data.fileLink).toMatch(LINK);
    expect(data.exportLink).toContain('/designer?export=3mf#design=');
    expect(result.content).toContainEqual(
      expect.objectContaining({ type: 'resource_link', uri: data.fileLink })
    );
    const [stored] = [...mocks.store.values()];
    const record = parseBinFilesLinkRecord(stored ?? '');
    expect(record?.format).toBe('3mf');
    expect(JSON.parse(record?.design ?? '{}')).toMatchObject({
      type: 'gridfinity-bin-design',
      name: 'Tray',
      params: { width: 3 },
    });
  });

  it('gives design_bin no download link while the print files are off', async () => {
    vi.stubEnv('BIN_FILES_ENABLED', '');
    const result = await callDesignBin({
      name: 'Tray',
      set: [{ path: 'width', value: 3 }],
      exportFormat: 'stl',
    });
    expect(result.structuredContent).toHaveProperty('exportLink');
    expect(result.structuredContent).not.toHaveProperty('fileLink');
    expect(result.content).not.toContainEqual(
      expect.objectContaining({ uri: expect.stringContaining('/api/bin-files/') })
    );
  });

  it('gives baseplate_setup a download link for the layout that its link opens', async () => {
    vi.stubEnv('BIN_FILES_ENABLED', 'true');
    const result = await callTool('baseplate_setup', {
      grid: { width: 4, depth: 3 },
      exportFormat: 'step',
    });
    const data = result.structuredContent as { fileLink?: string; settings: object };
    expect(data.fileLink).toMatch(LINK);
    expect(result.content).toContainEqual(
      expect.objectContaining({ type: 'resource_link', uri: data.fileLink })
    );
    const [stored] = [...mocks.store.values()];
    const record = parseBinFilesLinkRecord(stored ?? '');
    expect(record).toMatchObject({ format: 'step', kind: 'baseplate' });
    expect(JSON.parse(record?.design ?? '{}')).toMatchObject({
      drawer: { width: 4, depth: 3 },
      baseplateParams: data.settings,
    });
  });

  it('gives check_layout a download link for the ZIP of the layout file', async () => {
    vi.stubEnv('BIN_FILES_ENABLED', 'true');
    const result = await callTool('check_layout', { layout: LAYOUT_FILE, exportFormat: 'stl' });
    const data = result.structuredContent as { fileLink?: string };
    expect(data.fileLink).toMatch(LINK);
    expect(result.content).toContainEqual(
      expect.objectContaining({ type: 'resource_link', uri: data.fileLink })
    );
    const [stored] = [...mocks.store.values()];
    const record = parseBinFilesLinkRecord(stored ?? '');
    expect(record).toMatchObject({ format: 'stl', kind: 'layout' });
    expect(JSON.parse(record?.design ?? '{}')).toEqual(LAYOUT_FILE);
  });
});
