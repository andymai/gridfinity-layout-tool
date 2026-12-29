/**
 * When the kernel runs out of memory on a part after the bin, the combined
 * export sends back what it has and names the parts left, so the main thread
 * can build each of those on a new worker.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { hasDetachableFeet } from '@/shared/types/bin';
import { shouldGenerateLid } from '@/shared/utils/lidCompatibility';
import type { BinParams } from '@/shared/types/bin';
import type { ExportCombinedPayload } from '../../bridge/types';
import type * as WorkerContext from './workerContext';
import type * as LidOrchestrator from '../generators/lidOrchestrator';
import type * as FeetOrchestrator from '../generators/detachableFeetOrchestrator';
import type * as LabelTextFit from '../generators/labelTextFit';

const OUT_OF_MEMORY = new Error('memory access out of bounds');

const outcome = vi.hoisted(() => ({
  current: null as { value?: unknown; error?: unknown } | null,
}));

const heap = vi.hoisted(() => ({ bytes: 0 }));

vi.mock('../wasmInstantiator', () => ({
  ensureDesignFonts: vi.fn(async () => undefined),
  ensureFontsLoaded: vi.fn(async () => undefined),
  getKernelHeapBytes: () => heap.bytes,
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

vi.mock('../generators/labelTextFit', async (importOriginal) => ({
  ...(await importOriginal<typeof LabelTextFit>()),
  exportLabelTextOverflow: vi.fn(() => []),
}));

import { exportBin } from '../generators/binGenerator';
import { exportLidPieces } from '../generators/lidOrchestrator';
import { exportDetachableFeet } from '../generators/detachableFeetOrchestrator';
import { exportLabelTextOverflow } from '../generators/labelTextFit';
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

describe('handleExportCombined through the real runExport', () => {
  type Reply = Record<string, unknown>;
  const trap = () => new WebAssembly.RuntimeError('memory access out of bounds');
  let posted: Reply[] = [];
  let kernel: { fuse: () => void };
  let bin: typeof exportBin;
  let lid: typeof exportLidPieces;
  let feet: typeof exportDetachableFeet;
  let run: typeof handleExportCombined;

  const fallBack = (): void => {
    try {
      kernel.fuse();
    } catch {
      // The builder leaves the detail out.
    }
  };

  beforeEach(async () => {
    // The module reset below keeps the mocks, with what the last test gave them.
    vi.resetAllMocks();
    posted = [];
    heap.bytes = 4 * 1024 * 1024 * 1024;
    vi.stubGlobal('self', { postMessage: (reply: Reply) => posted.push(reply) });
    // A trap latches for the rest of the module's life.
    vi.resetModules();
    vi.doUnmock('./workerContext');
    const { latchTraps } = await import('../kernelTrapLatch');
    kernel = latchTraps({
      fuse(): void {
        throw trap();
      },
    });
    ({ exportBin: bin } = await import('../generators/binGenerator'));
    ({ exportLidPieces: lid } = await import('../generators/lidOrchestrator'));
    ({ exportDetachableFeet: feet } = await import('../generators/detachableFeetOrchestrator'));
    vi.mocked(lid).mockResolvedValue({
      pieces: [{ data: new ArrayBuffer(4), label: 'lid' }],
      lidFaceGroups,
    });
    vi.mocked(feet).mockResolvedValue({ data: new ArrayBuffer(4), fileName: 'feet.stl' });
    const { setKernelInitialized } =
      await import('@/features/generation/worker/handlers/workerContext');
    setKernelInitialized('occt-wasm');
    ({ handleExportCombined: run } = await import('./exportHandler'));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function reply(only?: ExportCombinedPayload['only']): Promise<Reply> {
    await run({
      type: 'EXPORT_COMBINED',
      payload: { params, requestId: 'r', format: 'stl', only },
    });
    const answers = posted.filter((r) => r.type !== 'PROGRESS');
    expect(answers).toHaveLength(1);
    return answers[0];
  }

  const labelsOf = (r: Reply): string[] => (r.pieces as { label: string }[]).map((p) => p.label);

  it('sends back the bin and the parts left when a part runs out of memory', async () => {
    vi.mocked(lid).mockImplementation(async () => {
      kernel.fuse();
      return { pieces: [] };
    });

    const answer = await reply();

    expect(answer).toMatchObject({
      type: 'COMBINED_EXPORT_RESULT',
      unfinished: ['lid', 'feet'],
    });
    expect(labelsOf(answer)).toEqual(['bin']);
    expect(feet).not.toHaveBeenCalled();
  });

  it('leaves a part to build again when its builder hid the trap', async () => {
    vi.mocked(lid).mockImplementation(async () => {
      fallBack();
      return { pieces: [{ data: new ArrayBuffer(4), label: 'lid' }], lidFaceGroups };
    });

    const answer = await reply();

    expect(answer).toMatchObject({
      type: 'COMBINED_EXPORT_RESULT',
      unfinished: ['lid', 'feet'],
    });
    expect(labelsOf(answer)).toEqual(['bin']);
    expect(answer).not.toHaveProperty('lidFaceGroups', lidFaceGroups);
  });

  it('leaves it to build again too when the caller has the bin already', async () => {
    vi.mocked(lid).mockImplementation(async () => {
      fallBack();
      return { pieces: [{ data: new ArrayBuffer(4), label: 'lid' }], lidFaceGroups };
    });
    vi.mocked(feet).mockImplementation(async () => {
      kernel.fuse();
      return null;
    });

    const answer = await reply('companions');

    expect(answer).toMatchObject({
      type: 'COMBINED_EXPORT_RESULT',
      unfinished: ['lid', 'feet'],
    });
    expect(labelsOf(answer)).toEqual([]);
    expect(answer).not.toHaveProperty('lidFaceGroups', lidFaceGroups);
    expect(bin).not.toHaveBeenCalled();
    expect(feet).not.toHaveBeenCalled();
  });

  it('does the same when the part then stops on another error', async () => {
    vi.mocked(feet).mockImplementation(async () => {
      fallBack();
      throw new Error('empty solid');
    });

    const answer = await reply();

    expect(answer).toMatchObject({ type: 'COMBINED_EXPORT_RESULT', unfinished: ['feet'] });
    expect(labelsOf(answer)).toEqual(['bin', 'lid']);
  });

  it('builds no part after a trap in the bin', async () => {
    vi.mocked(bin).mockImplementation(async () => {
      fallBack();
      return { data: new ArrayBuffer(8), fileName: 'bin.stl' };
    });

    expect(await reply()).toMatchObject({ type: 'ERROR', errorCode: 'OUT_OF_MEMORY' });
    expect(lid).not.toHaveBeenCalled();
  });

  it('builds no bin after a trap that the label text report hid', async () => {
    vi.mocked(exportLabelTextOverflow).mockImplementation(() => {
      fallBack();
      return [];
    });

    expect(await reply()).toMatchObject({ type: 'ERROR', errorCode: 'OUT_OF_MEMORY' });
    expect(bin).not.toHaveBeenCalled();
  });

  it('sends no file when a part traps with memory to spare', async () => {
    heap.bytes = 128 * 1024 * 1024;
    vi.mocked(lid).mockImplementation(async () => {
      fallBack();
      return { pieces: [{ data: new ArrayBuffer(4), label: 'lid' }], lidFaceGroups };
    });

    expect(await reply()).toMatchObject({ type: 'ERROR', errorCode: 'KERNEL_CRASHED' });
    expect(lid).toHaveBeenCalled();
  });

  it('sends no file of a part built alone when its builder hid the trap', async () => {
    vi.mocked(lid).mockImplementation(async () => {
      fallBack();
      return { pieces: [{ data: new ArrayBuffer(4), label: 'lid' }], lidFaceGroups };
    });

    expect(await reply('lid')).toMatchObject({ type: 'ERROR', errorCode: 'OUT_OF_MEMORY' });
  });

  it('reads which label text does not fit before a part can break the kernel', async () => {
    const overflow = [{ scope: 'compartment' as const, index: 0 }];
    let broken = false;
    vi.mocked(lid).mockImplementation(async () => {
      broken = true;
      kernel.fuse();
      return { pieces: [] };
    });
    vi.mocked(exportLabelTextOverflow).mockImplementation(() => {
      expect(broken).toBe(false);
      return overflow;
    });

    expect(await reply()).toMatchObject({
      type: 'COMBINED_EXPORT_RESULT',
      unfinished: ['lid', 'feet'],
      labelTextOverflow: overflow,
    });
  });
});
