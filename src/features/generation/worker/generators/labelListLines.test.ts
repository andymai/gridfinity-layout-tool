// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { loadTestFonts } from '@/test/loadTestFonts';
import { withLabelListLine } from '@/shared/utils/labelList';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import { buildParams } from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import type * as CombinedExportModule from '@/features/generation/worker/generators/combinedExport';

let exportCombinedPieces: typeof CombinedExportModule.exportCombinedPieces;

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
  exportCombinedPieces = (await import('@/features/generation/worker/generators/combinedExport'))
    .exportCombinedPieces;
}, 60_000);

describe('label list lines', () => {
  it('gives each line a bin with its own label geometry', async () => {
    const params = buildParams({
      width: 1,
      depth: 1,
      height: 3,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      labelList: [['M3'], ['W']],
    });
    const lineBin = async (index: number): Promise<Uint8Array> => {
      const result = await exportCombinedPieces({
        params: withLabelListLine(params, index),
        format: 'stl',
      });
      return new Uint8Array(result.pieces[0].data);
    };

    const first = await lineBin(0);
    const second = await lineBin(1);
    expect(first.byteLength).toBeGreaterThan(84);
    expect(second.byteLength).toBeGreaterThan(84);
    expect(Buffer.from(first.slice(80)).equals(Buffer.from(second.slice(80)))).toBe(false);
  }, 120_000);
});
