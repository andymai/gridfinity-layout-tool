import { describe, expect, it, vi } from 'vitest';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import type { LayoutExportBridge } from '@/shell/layoutExport/exportLayoutFiles';
import { watchTraps } from './inProcessBridge';

const unused = (): Promise<never> => Promise.reject(new Error('Not used.'));

function bridgeOf(over: Partial<LayoutExportBridge>): LayoutExportBridge {
  return {
    exportBin: unused,
    exportCombined: unused,
    exportItem: unused,
    exportLabelPlates: unused,
    exportSplitBin: unused,
    exportBaseplate: unused,
    exportMargin: unused,
    exportConnectorKey: unused,
    ...over,
  };
}

// The layout export keeps a good archive when label plates or the baseplate fail, so a
// trap there never reaches the queue that replaces the kernel.
describe('watchTraps', () => {
  it('keeps a trap that the export catches, and raises it after the export', async () => {
    const watched = watchTraps(
      bridgeOf({
        exportLabelPlates: () => Promise.reject(new WebAssembly.RuntimeError('unreachable')),
      })
    );
    await expect(watched.bridge.exportLabelPlates([], {} as never, 'stl')).rejects.toThrow(
      'unreachable'
    );
    let raised: unknown = null;
    try {
      watched.rethrow();
    } catch (e) {
      raised = e;
    }
    expect(isWasmTrap(raised)).toBe(true);
  });

  it('refuses each later call, so no part is made on the broken kernel', async () => {
    const baseplate = vi.fn(unused);
    const watched = watchTraps(
      bridgeOf({
        exportLabelPlates: () => Promise.reject(new WebAssembly.RuntimeError('unreachable')),
        exportBaseplate: baseplate,
      })
    );
    await watched.bridge.exportLabelPlates([], {} as never, 'stl').catch(() => undefined);
    await expect(watched.bridge.exportBaseplate({} as never, 'stl')).rejects.toSatisfy(isWasmTrap);
    expect(baseplate).not.toHaveBeenCalled();
  });

  it('passes results and other failures through, and then raises nothing', async () => {
    const result = { data: new ArrayBuffer(1), format: 'stl' as const, fileName: 'Cup.stl' };
    const watched = watchTraps(
      bridgeOf({
        exportBin: () => Promise.resolve(result),
        exportLabelPlates: () => Promise.reject(new Error('A font did not load.')),
      })
    );
    await expect(watched.bridge.exportBin({} as never, 'stl')).resolves.toBe(result);
    await expect(watched.bridge.exportLabelPlates([], {} as never, 'stl')).rejects.toThrow('font');
    expect(() => watched.rethrow()).not.toThrow();
  });
});
