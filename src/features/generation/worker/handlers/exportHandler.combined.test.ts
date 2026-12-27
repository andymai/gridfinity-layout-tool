/**
 * When the kernel runs out of memory on a part after the bin, the combined
 * export sends back what it has and names the parts left, so the main thread
 * can build each of those on a new worker.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { hasDetachableFeet } from '@/shared/types/bin';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import type { BinParams } from '@/shared/types/bin';
import type { ExportCombinedPayload } from '../../bridge/types';
import type * as WorkerContext from './workerContext';
import type * as LidOrchestrator from '../generators/lidOrchestrator';
import type * as FeetOrchestrator from '../generators/detachableFeetOrchestrator';

const OUT_OF_MEMORY = new Error('memory access out of bounds');

const outcome = vi.hoisted(() => ({
  current: null as { value?: unknown; error?: unknown } | null,
}));

vi.mock('../wasmInstantiator', () => ({
  ensureDesignFonts: vi.fn(async () => undefined),
  ensureFontsLoaded: vi.fn(async () => undefined),
}));

vi.mock('./workerContext', async (importOriginal) => ({
  ...(await importOriginal<typeof WorkerContext>()),
  runExport: vi.fn(async (_requestId: string, _type: string, build: () => Promise<unknown>) => {
    try {
      outcome.current = { value: await build() };
    } catch (error) {
      outcome.current = { error };
    }
  }),
  reportProgress: vi.fn(),
  latchOutOfMemory: vi.fn((e: unknown) => e === OUT_OF_MEMORY),
}));

vi.mock('../generators/binGenerator', () => ({
  exportBin: vi.fn(async () => ({
    data: new ArrayBuffer(8),
    faceGroups: [{ start: 0, count: 1, tag: 0 }],
  })),
}));

vi.mock('../generators/lidOrchestrator', async (importOriginal) => ({
  ...(await importOriginal<typeof LidOrchestrator>()),
  exportLidPieces: vi.fn(),
}));

vi.mock('../generators/detachableFeetOrchestrator', async (importOriginal) => ({
  ...(await importOriginal<typeof FeetOrchestrator>()),
  exportDetachableFeet: vi.fn(),
}));

import { exportBin } from '../generators/binGenerator';
import { exportLidPieces } from '../generators/lidOrchestrator';
import { exportDetachableFeet } from '../generators/detachableFeetOrchestrator';
import { handleExportCombined } from './exportHandler';

const params: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true, feet: 'detachable' },
  lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true },
};

const lidFaceGroups = [{ start: 0, count: 2, tag: 0 }];

function combined(only?: ExportCombinedPayload['only']): Promise<void> {
  return handleExportCombined({
    type: 'EXPORT_COMBINED',
    payload: { params, requestId: 'r', format: 'stl', only },
  });
}

function labels(): string[] {
  const value = outcome.current?.value as { pieces: { label: string }[] };
  return value.pieces.map((p) => p.label);
}

describe('handleExportCombined on a kernel that runs out of memory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    outcome.current = null;
    vi.mocked(exportLidPieces).mockResolvedValue({
      pieces: [{ data: new ArrayBuffer(4), label: 'lid' }],
      lidFaceGroups,
    });
    vi.mocked(exportDetachableFeet).mockResolvedValue({
      data: new ArrayBuffer(4),
      fileName: 'feet.stl',
    });
  });

  it('has a lid and feet, so the parts below are real', () => {
    expect(shouldGenerateLid(params)).toBe(true);
    expect(hasDetachableFeet(params.base)).toBe(true);
  });

  it('sends back the bin and the parts left when a part runs out of memory', async () => {
    vi.mocked(exportLidPieces).mockRejectedValue(OUT_OF_MEMORY);

    await combined();

    expect(labels()).toEqual(['bin']);
    expect(outcome.current?.value).toMatchObject({
      faceGroups: [{ start: 0, count: 1, tag: 0 }],
      unfinished: ['lid', 'feet'],
    });
    expect(exportDetachableFeet).not.toHaveBeenCalled();
  });

  it('reports any other failure on a part as an error', async () => {
    const failure = new Error('BRep boolean operation failed');
    vi.mocked(exportLidPieces).mockRejectedValue(failure);

    await combined();

    expect(outcome.current).toEqual({ error: failure });
  });

  it('builds every part in one call when the memory holds', async () => {
    await combined();

    expect(labels()).toEqual(['bin', 'lid', 'feet']);
    expect(outcome.current?.value).toMatchObject({ lidFaceGroups });
    expect(outcome.current?.value).not.toHaveProperty('unfinished');
  });

  it('builds only the part it is asked for, without the bin', async () => {
    await combined('lid');

    expect(exportBin).not.toHaveBeenCalled();
    expect(exportDetachableFeet).not.toHaveBeenCalled();
    expect(labels()).toEqual(['lid']);
    expect(outcome.current?.value).toMatchObject({ lidFaceGroups });
  });

  it('builds every part without the bin for a caller that has the bin already', async () => {
    await combined('companions');

    expect(exportBin).not.toHaveBeenCalled();
    expect(labels()).toEqual(['lid', 'feet']);
    expect(outcome.current?.value).toMatchObject({ lidFaceGroups });
    expect(outcome.current?.value).not.toHaveProperty('unfinished');
  });

  it('names the parts left when it runs out of memory without the bin', async () => {
    vi.mocked(exportDetachableFeet).mockRejectedValue(OUT_OF_MEMORY);

    await combined('companions');

    expect(exportBin).not.toHaveBeenCalled();
    expect(labels()).toEqual(['lid']);
    expect(outcome.current?.value).toMatchObject({ lidFaceGroups, unfinished: ['feet'] });
  });

  it('answers with no pieces for a part the design does not have', async () => {
    await combined('slant-support');

    expect(exportBin).not.toHaveBeenCalled();
    expect(labels()).toEqual([]);
  });
});
