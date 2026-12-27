import { describe, it, expect, vi } from 'vitest';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { WorkerRequestError } from './bridgeTypes';
import { GenerationBridge } from './GenerationBridge';
import { WorkerPool } from './WorkerPool';

describe('WorkerPool', () => {
  it('is defined', () => {
    expect(WorkerPool).toBeDefined();
  });

  it('starts with size 0', () => {
    const pool = new WorkerPool();
    expect(pool.size).toBe(0);
    expect(pool.isDestroyed).toBe(false);
    pool.destroy();
  });

  it('destroy sets isDestroyed', () => {
    const pool = new WorkerPool();
    pool.destroy();
    expect(pool.isDestroyed).toBe(true);
  });

  it('destroy is idempotent', () => {
    const pool = new WorkerPool();
    pool.destroy();
    pool.destroy(); // should not throw
    expect(pool.isDestroyed).toBe(true);
  });

  it('gives every worker the same work, and waits for all of them', async () => {
    const init = vi.spyOn(GenerationBridge.prototype, 'init').mockResolvedValue(undefined);
    const pool = new WorkerPool(3);
    const queue = [1, 2, 3, 4, 5].values();
    const done: number[] = [];
    const used = new Set<GenerationBridge>();
    await pool.onEachWorker(async (bridge) => {
      for (const job of queue) {
        used.add(bridge);
        await Promise.resolve();
        done.push(job);
      }
    });
    expect(done).toHaveLength(5);
    expect(used.size).toBe(3);
    pool.destroy();
    init.mockRestore();
  });

  it('gives a failure of one worker only when the others are done too', async () => {
    const init = vi.spyOn(GenerationBridge.prototype, 'init').mockResolvedValue(undefined);
    const pool = new WorkerPool(2);
    const failure = new Error('no wire');
    let finish: () => void = () => {};
    const slow = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let calls = 0;
    const settled = vi.fn();

    const all = pool
      .onEachWorker(() => (++calls === 1 ? Promise.reject(failure) : slow))
      .catch(settled);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toBe(2);
    expect(settled).not.toHaveBeenCalled();

    finish();
    await all;
    expect(settled).toHaveBeenCalledExactlyOnceWith(failure);
    pool.destroy();
    init.mockRestore();
  });

  it('exports a baseplate piece once more when its worker crashed', async () => {
    const init = vi.spyOn(GenerationBridge.prototype, 'init').mockResolvedValue(undefined);
    const crash = new WorkerRequestError('Geometry kernel crashed', 'KERNEL_CRASHED');
    const build = vi
      .spyOn(GenerationBridge.prototype, 'exportBaseplate')
      .mockResolvedValue({ data: new ArrayBuffer(4), fileName: 'plate.stl', format: 'stl' })
      .mockRejectedValueOnce(crash);
    const pool = new WorkerPool(2);
    const progress = vi.fn();
    const plate = {} as ResolvedBaseplateParams;

    const pieces = await pool.exportBaseplates([plate, plate, plate], 'stl', progress);

    expect(pieces.map((piece) => piece.index)).toEqual([0, 1, 2]);
    expect(build).toHaveBeenCalledTimes(4);
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    pool.destroy();
    init.mockRestore();
    build.mockRestore();
  });

  it('starts no more pieces after one failed, and waits for those under way', async () => {
    const init = vi.spyOn(GenerationBridge.prototype, 'init').mockResolvedValue(undefined);
    const failure = new WorkerRequestError('no wire', 'EMPTY_GEOMETRY');
    let finish: () => void = () => {};
    const slow = new Promise<{ data: ArrayBuffer }>((resolve) => {
      finish = () => resolve({ data: new ArrayBuffer(1) });
    });
    const build = vi
      .spyOn(GenerationBridge.prototype, 'exportBaseplate')
      .mockReturnValue(slow as ReturnType<GenerationBridge['exportBaseplate']>)
      .mockRejectedValueOnce(failure);
    const pool = new WorkerPool(2);
    const plate = {} as ResolvedBaseplateParams;
    const settled = vi.fn();

    const all = pool.exportBaseplates([plate, plate, plate, plate], 'stl').catch(settled);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).not.toHaveBeenCalled();

    finish();
    await all;
    expect(settled).toHaveBeenCalledExactlyOnceWith(failure);
    expect(build).toHaveBeenCalledTimes(2);
    pool.destroy();
    init.mockRestore();
    build.mockRestore();
  });

  it('reports a failed preview piece at once, and starts no more pieces', async () => {
    const init = vi.spyOn(GenerationBridge.prototype, 'init').mockResolvedValue(undefined);
    const failure = new WorkerRequestError('no wire', 'EMPTY_GEOMETRY');
    const stuck = new Promise<never>(() => {});
    const build = vi
      .spyOn(GenerationBridge.prototype, 'generateBaseplateImmediate')
      .mockReturnValue(stuck)
      .mockRejectedValueOnce(failure);
    const pool = new WorkerPool(2);
    const plate = {} as ResolvedBaseplateParams;

    await expect(pool.generateBaseplates([plate, plate, plate, plate])).rejects.toBe(failure);
    expect(build).toHaveBeenCalledTimes(2);
    pool.destroy();
    init.mockRestore();
    build.mockRestore();
  });

  it('rejects ensureWorkers after destroy', async () => {
    const pool = new WorkerPool();
    pool.destroy();
    await expect(pool.ensureWorkers()).rejects.toThrow('Pool has been destroyed');
  });

  it('rejects generateBaseplates when not initialized', async () => {
    const pool = new WorkerPool();
    // ensureWorkers will fail in test env (no WASM), but generateBaseplates
    // should still fail with a meaningful error
    await expect(pool.generateBaseplates([])).rejects.toThrow();
    pool.destroy();
  });

  it('rejects generateSplitPreview when not initialized', async () => {
    const pool = new WorkerPool();
    await expect(
      pool.generateSplitPreview({} as Parameters<WorkerPool['generateSplitPreview']>[0], [], [], 4)
    ).rejects.toThrow();
    pool.destroy();
  });

  it('accepts custom pool size', () => {
    const pool = new WorkerPool(2);
    expect(pool.size).toBe(0); // not yet initialized
    pool.destroy();
  });

  it('size is 0 before ensureWorkers is called', () => {
    const pool = new WorkerPool(4);
    expect(pool.size).toBe(0);
    pool.destroy();
  });
});
