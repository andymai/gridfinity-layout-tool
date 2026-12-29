// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import type { GenerationBridge } from '@/shared/generation/bridge';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { boxStl } from '@/test/meshFixtures';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { estimateBatch } from './batchEstimate';
import { planBatchExport } from './batchPlan';
import type { BatchEntry, BatchPlan } from './batchPlan';
import type { BatchExportSettings } from './exportBatchJob';
import { ZipBlobWriter } from '@/shared/generation/zipBlobWriter';
import { runBatchExport } from './runBatchExport';
import type { BatchExportRequest, BatchProgress } from './runBatchExport';

const BED = { widthMm: 256, depthMm: 256 };

/** A box that covers the footprint of a bin. */
function box(params: Pick<BinParams, 'width' | 'depth'>): ArrayBuffer {
  const [x, y, z] = [params.width * 42, params.depth * 42, 20];
  const positions = [0, 0, 0, x, 0, 0, x, y, 0, 0, y, 0, 0, 0, z, x, 0, z, x, y, z, 0, y, z];
  const faces = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4];
  const sides = [1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  return buildSTLBufferFromIndexed(
    new Float32Array(positions),
    new Float32Array(0),
    new Uint32Array([...faces, ...sides]),
    'box'
  );
}

function bridge(fail: (params: BinParams) => Error | null = () => null): GenerationBridge {
  const exportCombined = vi.fn((params: BinParams) => {
    const error = fail(params);
    if (error) return Promise.reject(error);
    const lid = params.lid.enabled ? [{ data: box(params), label: 'lid' }] : [];
    return Promise.resolve({ pieces: [{ data: box(params), label: 'bin' }, ...lid] });
  });
  const exportSplitBin = vi.fn((params: BinParams) =>
    Promise.resolve({
      pieces: ['A1', 'B1'].map((label) => ({ data: box({ ...params, width: 1 }), label })),
    })
  );
  return { exportCombined, exportSplitBin } as unknown as GenerationBridge;
}

const design = (name: string, over: Partial<BinParams> = {}): BatchEntry => ({
  id: name,
  name,
  fileStem: name,
  source: { kind: 'bin', params: { ...DEFAULT_BIN_PARAMS, ...over } },
});

const plan = (entries: BatchEntry[], format: BatchExportSettings['format'] = 'stl'): BatchPlan =>
  planBatchExport(entries, { format, printBed: BED, splitMode: 'equal' });

function run(
  entries: BatchEntry[],
  settings: Partial<BatchExportSettings> = {},
  workers = [bridge(), bridge()],
  more: Partial<BatchExportRequest> = {}
): ReturnType<typeof runBatchExport> {
  const format = settings.format ?? 'stl';
  return runBatchExport({
    jobs: plan(entries, format).jobs,
    settings: {
      format,
      output: 'files',
      printBed: BED,
      printSettings: DEFAULT_PRINT_SETTINGS,
      split: {},
      ...settings,
    },
    baseName: 'my-bins',
    pool: {
      onEachWorker: async (work) => {
        await Promise.all(workers.map(work));
      },
    },
    ...more,
  });
}

async function filesIn(result: Awaited<ReturnType<typeof run>>): Promise<string[]> {
  if (!result.file) return [];
  return Object.keys(unzipSync(new Uint8Array(await result.file.blob.arrayBuffer()))).sort();
}

const withCode = (code: string): Error => Object.assign(new Error(code), { code });

describe('batch design export', () => {
  it('builds one file per selected design', async () => {
    const progress: BatchProgress[] = [];
    const entries = [design('Screws'), design('Pens', { width: 3 }), design('Screws')];
    const result = await run(entries, {}, undefined, { onProgress: (p) => progress.push(p) });
    expect(result.file?.fileName).toBe('my-bins.zip');
    expect(await filesIn(result)).toEqual(['Pens.stl', 'Screws-2.stl', 'Screws.stl']);
    expect(result.failed).toEqual([]);
    expect(progress.map(({ done, total }) => `${done}/${total}`)).toEqual([
      '0/3',
      '1/3',
      '2/3',
      '3/3',
    ]);
    expect(progress[3].fraction).toBeCloseTo(1);
  });

  it('continues after one design fails', async () => {
    const worker = bridge(({ width }) => (width === 3 ? withCode('EMPTY_GEOMETRY') : null));
    const entries = [design('A'), design('Broken', { width: 3 }), design('B', { width: 1 })];
    const result = await run(entries, {}, [worker]);
    expect(await filesIn(result)).toEqual(['A.stl', 'B.stl']);
    expect(result.failed.map(({ name }) => name)).toEqual(['Broken']);
  });

  it('gives no file when every design fails', async () => {
    const result = await run([design('A')], {}, [bridge(() => withCode('EMPTY_GEOMETRY'))]);
    expect(result.file).toBeNull();
    expect(result.failed).toHaveLength(1);
  });

  it('tries again only where the bridge does not and where it can help', async () => {
    const attempts = async (code: string, width = 1): Promise<number> => {
      const worker = bridge(() => withCode(code));
      vi.mocked(worker.exportSplitBin).mockRejectedValue(withCode(code));
      const result = await run([design('A', { width })], {}, [worker]);
      expect(result.failed).toHaveLength(1);
      return (
        vi.mocked(worker.exportCombined).mock.calls.length +
        vi.mocked(worker.exportSplitBin).mock.calls.length
      );
    };
    expect(await attempts('KERNEL_CRASHED')).toBe(2);
    expect(await attempts('TIMEOUT')).toBe(1);
    expect(await attempts('INVALID_PARAMS')).toBe(1);
    // The bridge runs a whole bin again by itself, but not a split one.
    expect(await attempts('OUT_OF_MEMORY')).toBe(1);
    expect(await attempts('OUT_OF_MEMORY', 9)).toBe(2);
  });

  it('keeps a design that builds at the second try', async () => {
    let first = true;
    const worker = bridge(() => {
      if (!first) return null;
      first = false;
      return withCode('KERNEL_CRASHED');
    });
    expect((await run([design('A')], {}, [worker])).failed).toEqual([]);
  });

  it('puts the pieces of one design in a folder', async () => {
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    const entries = [design('Box', { lid }), design('Long', { width: 9 }), design('Plain')];
    const stl = ['Box/Box.stl', 'Box/Box_lid.stl', 'Long/Long_A1.stl', 'Long/Long_B1.stl'];
    expect(await filesIn(await run(entries))).toEqual([...stl, 'Plain.stl']);
    const threeMF = ['Box.3mf', 'Long/Long_A1.3mf', 'Long/Long_B1.3mf', 'Plain.3mf'];
    expect(await filesIn(await run(entries, { format: '3mf' }))).toEqual(threeMF);
  });

  describe('a bin whose mesh has an absent triangle', () => {
    const faultyWorker = (): GenerationBridge => {
      const worker = bridge();
      vi.mocked(worker.exportCombined).mockImplementation(({ width, lid }) => {
        const lids = lid.enabled ? [{ data: boxStl({ open: true }), label: 'lid' }] : [];
        const pieces = [{ data: boxStl({ open: width === 3 }), label: 'bin' }, ...lids];
        return Promise.resolve({ pieces, format: 'stl' });
      });
      vi.mocked(worker.exportSplitBin).mockResolvedValue({
        pieces: [
          { data: boxStl(), label: 'A1', col: 0, row: 0 },
          { data: boxStl({ open: true }), label: 'B1', col: 1, row: 0 },
        ],
      });
      return worker;
    };
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    const entries = [
      design('Good'),
      design('Open', { width: 3 }),
      design('Lidded', { lid }),
      design('Long', { width: 9 }),
    ];

    it.each([
      ['stl', 'files'],
      ['3mf', 'files'],
      ['3mf', 'project'],
    ] as const)('is named, and the %s download as %s has every bin', async (format, output) => {
      const result = await run(entries, { format, output }, [faultyWorker()]);
      expect(result.faulty).toEqual(['Open', 'Lidded', 'Long']);
      expect(result.failed).toEqual([]);
      if (output === 'project') expect(result.file?.fileName).toBe('my-bins.3mf');
      else {
        const files = (await filesIn(result)).join();
        for (const { name } of entries) expect(files).toContain(name);
      }
    });

    it('has the name of its file when designs share a name', async () => {
      const twins = [design('Box'), design('Box', { width: 3 })];
      expect((await run(twins, {}, [faultyWorker()])).faulty).toEqual(['Box-2']);
    });

    it('gives no warning as STEP', async () => {
      const result = await run(entries, { format: 'step' }, [faultyWorker()]);
      expect(result.faulty).toEqual([]);
      expect(await filesIn(result)).toContain('Good.step');
    });
  });

  it('packs a project of all designs on plates', async () => {
    const entries = ['A', 'B', 'C'].map((name) => design(name, { width: 4, depth: 4 }));
    const result = await run(entries, { format: '3mf', output: 'project' });
    expect(result.file?.fileName).toBe('my-bins.3mf');
    expect(await filesIn(result)).toContain('3D/3dmodel.model');
    expect(result.plateCount).toBe(3);
    expect(result.oversize).toEqual([]);
  });

  it('stops the run when a file does not fit in the download', async () => {
    const add = vi.spyOn(ZipBlobWriter.prototype, 'add').mockRejectedValue(new Error('full'));
    const worker = bridge();
    const entries = [design('A'), design('B'), design('C')];
    await expect(run(entries, {}, [worker])).rejects.toMatchObject({ cause: { message: 'full' } });
    expect(worker.exportCombined).toHaveBeenCalledTimes(1);
    add.mockRestore();
  });

  it('stops when the user cancels while the project is packed', async () => {
    const abort = new AbortController();
    const project = { format: '3mf', output: 'project' } as const;
    const read = vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementationOnce(() => {
      abort.abort();
      return Promise.resolve(new ArrayBuffer(8));
    });
    const export_ = run([design('A')], project, [bridge()], { signal: abort.signal });
    await expect(export_).rejects.toMatchObject({ name: 'AbortError' });
    expect(read).toHaveBeenCalledTimes(1);
    read.mockRestore();
  });

  it('stops when the user cancels', async () => {
    const abort = new AbortController();
    const worker = bridge(() => {
      abort.abort();
      return null;
    });
    const export_ = run([design('A'), design('B')], {}, [worker], { signal: abort.signal });
    await expect(export_).rejects.toMatchObject({ name: 'AbortError' });
    expect(worker.exportCombined).toHaveBeenCalledTimes(1);
  });
});

describe('planBatchExport', () => {
  const mesh = { name: 'm', data: '', triangleCount: 1, sizeMm: { x: 1, y: 1, z: 1 } };

  it('leaves out what cannot build, with the reason', () => {
    const entries: BatchEntry[] = [
      { id: 'gone', name: 'Gone', fileStem: 'Gone', source: null },
      {
        id: 'scan',
        name: 'Scan',
        fileStem: 'Scan',
        source: { kind: 'mesh', asset: mesh as never },
      },
      design('Low', { height: 1, base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true } }),
      design('Good'),
    ];
    const step = plan(entries, 'step');
    expect(step.jobs.map(({ name }) => name)).not.toContain('Scan');
    expect(step.skipped).toContainEqual({ id: 'gone', name: 'Gone', reason: 'missing' });
    expect(step.skipped).toContainEqual({ id: 'scan', name: 'Scan', reason: 'mesh' });
    expect(plan(entries, 'stl').jobs.map(({ name }) => name)).toContain('Scan');
  });

  it('numbers a repeated name at its end, also where the name has a dot', () => {
    const names = plan([design('Pin 1.5'), design('Pin 1.5'), design('pin 1.5')]).jobs;
    expect(names.map(({ fileStem }) => fileStem)).toEqual(['Pin 1.5', 'Pin 1.5-2', 'pin 1.5-3']);
  });

  it('gives each model a name that cannot leave the download or clash with a file', () => {
    const stems = (...names: string[]): string[] =>
      plan(names.map((name) => design(name))).jobs.map(({ fileStem }) => fileStem);
    expect(stems('Nuts/Bolts', '../Box', '..', '')).toEqual([
      'Nuts_Bolts',
      '_Box',
      'design',
      'design-2',
    ]);
    expect(stems('Box', 'Box.stl', 'box.STL')).toEqual(['Box', 'Box-2', 'box-3']);
  });

  it('splits a bin that is larger than the bed, unless its design keeps it whole', () => {
    const [long, whole, small] = plan([
      design('Long', { width: 9 }),
      design('Whole', { width: 9, splitToFitBed: false }),
      design('Small'),
    ]).jobs;
    expect(long.split?.totalPieceCount).toBe(2);
    expect(whole.split).toBeNull();
    expect(small.split).toBeNull();
  });
});

describe('estimateBatch', () => {
  const sizes = Array.from({ length: 100 }, (_, i) => design(`${i}`, { width: 6, depth: 6 }));
  const { jobs } = plan(sizes);
  const heavy = plan(
    sizes.map((_, i) =>
      design(`${i}`, {
        width: 6,
        depth: 6,
        base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true, halfSockets: true },
      })
    )
  ).jobs;

  it('costs more for heavy feet, and less with more workers', () => {
    const files = { format: 'stl', output: 'files' } as const;
    const plain = estimateBatch(jobs, { ...files, workers: 4 });
    expect(estimateBatch(heavy, { ...files, workers: 4 }).seconds).toBeGreaterThan(
      plain.seconds * 5
    );
    expect(estimateBatch(jobs, { ...files, workers: 1 }).seconds).toBeCloseTo(plain.seconds * 4);
  });

  it('allows a smaller project than a ZIP', () => {
    const at = { format: '3mf', workers: 4 } as const;
    expect(estimateBatch(heavy, { ...at, output: 'files' }).tooLarge).toBe(false);
    expect(estimateBatch(heavy, { ...at, output: 'project' }).tooLarge).toBe(true);
  });
});
