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
  it.each([
    ['a crash', crash()],
    ['no more memory', new WorkerRequestError('Out of memory', 'OUT_OF_MEMORY')],
  ])('runs an export of the bridge once more after %s, with the same input', async (_, failure) => {
    class Bridge {
      calls = 0;
      async exportBin(size: number): Promise<number> {
        if (++this.calls === 1) throw failure;
        return size;
      }
    }
    const bridge = new Bridge();

    await expect(withCrashRetry(bridge).exportBin(3)).resolves.toBe(3);
    expect(bridge.calls).toBe(2);
  });

  it('holds the preview while the second try runs, also when that fails', async () => {
    const order: string[] = [];
    const bridge = {
      holdPreview: () => void order.push('hold'),
      resumePreview: () => void order.push('resume'),
      exportBin: async (): Promise<void> => {
        order.push('export');
        throw crash();
      },
    };

    await expect(withCrashRetry(bridge).exportBin()).rejects.toThrow('Geometry kernel crashed');
    expect(order).toEqual(['export', 'hold', 'export', 'resume']);
  });

  it('leaves the second try of a combined export to the bridge, which has its own', async () => {
    const failure = crash();
    const exportCombined = vi.fn(
      async (_params: string, _format: string, _options?: object): Promise<void> => {
        throw failure;
      }
    );
    const retried = withCrashRetry({ exportCombined });

    await expect(retried.exportCombined('bin', 'stl', { only: 'lid' })).rejects.toBe(failure);

    expect(exportCombined).toHaveBeenCalledExactlyOnceWith('bin', 'stl', {
      only: 'lid',
      rerunAfterCrash: true,
    });
  });
});
