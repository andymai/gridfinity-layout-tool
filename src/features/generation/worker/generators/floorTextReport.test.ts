import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { handleExport, handleExportCombined } from '../handlers/exportHandler';
import { handleGenerate } from '../handlers/generateHandler';
import { handleSplitExport } from '../handlers/splitHandler';
import { setKernelInitialized } from '../handlers/workerContext';
import { loadOcctWasm } from '../wasmInstantiator';
import { floorTextReport } from './floorTextReport';
import { computeFloorTextLayout } from './floorTextLayout';
import type * as FloorTextLayout from './floorTextLayout';

vi.mock('./floorTextLayout', async (importOriginal) => {
  const actual = await importOriginal<typeof FloorTextLayout>();
  return { ...actual, computeFloorTextLayout: vi.fn(actual.computeFloorTextLayout) };
});

/** A 1x1 bin with this many compartments side by side and this text on its floor. */
function bin(cols: number, floorText: string, over: Partial<BinParams> = {}): BinParams {
  const cells = Array.from({ length: cols }, (_, i) => i);
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 1,
    depth: 1,
    height: 3,
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols, rows: 1, cells },
    surfaceText: { floorText },
    ...over,
  };
}

const replies: Record<string, unknown>[] = [];

beforeAll(async () => {
  vi.stubGlobal('self', { postMessage: (reply: Record<string, unknown>) => replies.push(reply) });
  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(new Response(readFileSync(join(process.cwd(), url))))
  );
  await loadOcctWasm();
  setKernelInitialized('occt-wasm');
}, 60_000);

afterAll(() => {
  vi.unstubAllGlobals();
});

const requestId = 'r';
const REQUESTS = {
  MESH_RESULT: (params: BinParams) =>
    handleGenerate({ type: 'GENERATE', payload: { params, requestId } }),
  EXPORT_RESULT: (params: BinParams) =>
    handleExport({ type: 'EXPORT', payload: { params, requestId, format: 'stl' } }),
  COMBINED_EXPORT_RESULT: (params: BinParams) =>
    handleExportCombined({
      type: 'EXPORT_COMBINED',
      payload: { params, requestId, format: 'stl' },
    }),
  SPLIT_EXPORT_RESULT: (params: BinParams) =>
    handleSplitExport({
      type: 'EXPORT_SPLIT',
      payload: { params, requestId, format: 'stl', cutPlanesX: [], cutPlanesY: [0] },
    }),
};

describe.each(Object.entries(REQUESTS))('%s', (type, send) => {
  const reply = async (params: BinParams): Promise<Record<string, unknown>> => {
    replies.length = 0;
    await send(params);
    const [answer] = replies.filter((r) => r.type !== 'PROGRESS');
    expect(answer).toMatchObject({ type });
    return answer;
  };

  it('says that the floor text found no room', async () => {
    expect((await reply(bin(2, 'M3 screws'))).floorTextOmitted).toBe(true);
  });

  it('says nothing about a floor text that fits', async () => {
    expect((await reply(bin(1, 'M3 screws'))).floorTextOmitted).toBeUndefined();
  });
});

describe('floorTextReport', () => {
  it('follows the build: more compartments leave less room', () => {
    expect(floorTextReport(bin(2, 'M3'))).toEqual({});
    expect(floorTextReport(bin(3, 'M3 nuts'))).toEqual({ floorTextOmitted: true });
  });

  it('says nothing where the bin has no text, or no floor to carry one', () => {
    expect(floorTextReport(bin(3, ' '))).toEqual({});
    expect(floorTextReport(bin(3, 'M3 nuts', { style: 'slotted' }))).toEqual({});
  });

  it('costs nobody the export when the check itself fails', () => {
    vi.mocked(computeFloorTextLayout).mockImplementationOnce(() => {
      throw new Error('boom');
    });
    expect(floorTextReport(bin(1, 'M3'))).toEqual({});
  });
});
