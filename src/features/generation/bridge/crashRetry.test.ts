import { describe, expect, it, vi } from 'vitest';
import { ExportTimeoutError, WorkerRequestError, WorkerResetError } from './bridgeTypes';
import { lostItsWorker, runAgainIfCrashed, withCrashRetry } from './crashRetry';

const crash = (): Error => new WorkerRequestError('Geometry kernel crashed', 'KERNEL_CRASHED');

describe('runAgainIfCrashed', () => {
  it.each([
    ['a crash', crash()],
    ['no more memory', new WorkerRequestError('Out of memory', 'OUT_OF_MEMORY')],
    ['a reset for another request', new WorkerResetError('Worker was reset')],
  ])('runs an export once more after %s', async (_, error) => {
    const run = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce('file');

    await expect(runAgainIfCrashed(run)).resolves.toBe('file');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('gives the second crash to the caller', async () => {
    const second = crash();
    const run = vi.fn().mockRejectedValueOnce(crash()).mockRejectedValueOnce(second);

    await expect(runAgainIfCrashed(run)).rejects.toBe(second);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a failed build', new WorkerRequestError('no wire', 'BREP_BOOLEAN_FAILED')],
    ['a timeout', new ExportTimeoutError()],
    ['a newer export in its place', new Error('Export superseded')],
    // The server runs the exports in its own process, and replaces the kernel itself.
    ['a trap without a worker', new WebAssembly.RuntimeError('memory access out of bounds')],
  ])('does not run it again after %s', async (_, error) => {
    const run = vi.fn().mockRejectedValue(error);

    await expect(runAgainIfCrashed(run)).rejects.toBe(error);
    expect(run).toHaveBeenCalledTimes(1);
    expect(lostItsWorker(error)).toBe(false);
  });
});

describe('withCrashRetry', () => {
  const outOfMemory = new WorkerRequestError('Out of memory', 'OUT_OF_MEMORY');

  class Bridge {
    calls = 0;
    private readonly failure: Error;
    constructor(failure: Error) {
      this.failure = failure;
    }
    async exportBin(size: number): Promise<number> {
      if (++this.calls === 1) throw this.failure;
      return size;
    }
    exportCombined(size: number): Promise<number> {
      return this.exportBin(size);
    }
  }

  it.each([
    ['exportBin', crash()],
    ['exportBin', outOfMemory],
    ['exportCombined', crash()],
  ] as const)('runs %s once more, with the same input', async (name, failure) => {
    const bridge = new Bridge(failure);

    await expect(withCrashRetry(bridge)[name](3)).resolves.toBe(3);
    expect(bridge.calls).toBe(2);
  });

  it('leaves a combined export that ran out of memory to the bridge', async () => {
    const bridge = new Bridge(outOfMemory);

    await expect(withCrashRetry(bridge).exportCombined(3)).rejects.toBe(outOfMemory);
    expect(bridge.calls).toBe(1);
  });
});
