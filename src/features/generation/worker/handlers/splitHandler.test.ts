/**
 * A split export reports the captions that print blank, as a whole export does.
 * The cut itself is stubbed. The text is measured with the real kernel and font.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import { initTestKernel } from '@/test/initTestKernel';
import { handleSplitExport } from '@/features/generation/worker/handlers/splitHandler';
import type * as WorkerContext from '@/features/generation/worker/handlers/workerContext';

const outcome = vi.hoisted(() => ({ value: null as unknown }));
const PIECES = vi.hoisted(() => [{ data: new ArrayBuffer(4), label: 'r1c1', col: 1, row: 1 }]);

vi.mock('@/features/generation/worker/wasmInstantiator', () => ({
  ensureDesignFonts: vi.fn(async () => undefined),
}));

vi.mock('@/features/generation/worker/handlers/workerContext', async (importOriginal) => ({
  ...(await importOriginal<typeof WorkerContext>()),
  runExport: vi.fn(async (_requestId: string, _type: string, build: () => Promise<unknown>) => {
    outcome.value = await build();
  }),
  reportProgress: vi.fn(),
}));

vi.mock('@/features/generation/worker/generators/binGenerator', () => ({
  exportSplitBin: vi.fn(async () => ({ pieces: PIECES })),
}));

beforeAll(async () => {
  await initTestKernel();
  await loadTestFonts();
}, 30_000);

function split(compartmentTexts: string[]): Promise<void> {
  const params: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    textDefaults: DEFAULT_TEXT_STYLE_DEFAULTS,
    width: 1,
    depth: 2,
    compartments: { cols: 2, rows: 1, thickness: 1.2, cells: [0, 1], compartmentTexts },
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
  };
  return handleSplitExport({
    type: 'EXPORT_SPLIT',
    payload: { params, requestId: 'r', format: 'stl', cutPlanesX: [], cutPlanesY: [21] },
  });
}

describe('handleSplitExport', () => {
  beforeEach(() => {
    outcome.value = null;
  });

  it('names the caption that does not fit', async () => {
    await split(['M3', 'PHILLIPSPANHEADSTAINLESS114']);
    expect(outcome.value).toEqual({
      pieces: PIECES,
      labelTextOverflow: [{ scope: 'compartment', index: 1 }],
    });
  });

  it('reports nothing when each caption fits', async () => {
    await split(['M3', 'M4']);
    expect(outcome.value).toEqual({ pieces: PIECES });
  });
});
