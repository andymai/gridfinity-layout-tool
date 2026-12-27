import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { usePrintList } from '@/features/print-export/hooks/usePrintList';
import { resetCustomBinsCache } from '@/features/bin-designer/hooks/useCustomBins';
import { upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import { loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { ok } from '@/core/result';
import { useLayoutStore } from '@/core/store';
import { binId, designId } from '@/core/types';
import type { EnhancedPrintRow } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { resetTypeFontsForTest } from '@/shared/fonts/typeFontRegistry';
import { clearLabelPlateCountCache } from '@/shared/hooks/useLabelPlateCounts';
import type { BinParams } from '@/shared/types/bin';
import { serveTestFonts } from '@/test/testTypeMeasurer';
import { createTestBin, resetAllStores } from '@/test/testUtils';

vi.mock('@/features/bin-designer/storage/DesignerStorage', async (orig) => ({
  ...(await orig<object>()),
  loadDesign: vi.fn(),
}));

const DESIGN = designId('blank-tabs');
const SAVED_AT = '2026-11-12T00:00:00.000Z';

function placeLabelledBins(label: BinParams['label'], binLabels: readonly string[]): void {
  upsertRegistryEntry({
    id: DESIGN,
    name: 'Blank tabs',
    width: 1,
    depth: 1,
    height: 3,
    updatedAt: SAVED_AT,
  });
  vi.mocked(loadDesign).mockResolvedValue(
    ok({
      id: DESIGN,
      name: 'Blank tabs',
      params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3, label },
      thumbnail: null,
      createdAt: SAVED_AT,
      updatedAt: SAVED_AT,
      exportFileNameConfig: null,
    })
  );
  const { layout } = useLayoutStore.getState();
  useLayoutStore.setState({
    layout: {
      ...layout,
      bins: binLabels.map((binLabel, index) =>
        createTestBin({
          id: binId(`bin-${index}`),
          layerId: layout.layers[0].id,
          category: layout.categories[0].id,
          linkedDesignId: DESIGN,
          label: binLabel,
        })
      ),
    },
  });
}

function warnedLabels(rows: readonly EnhancedPrintRow[]): string[] {
  return rows
    .filter((row) => row.labelTabsWithoutText === true)
    .map((row) => row.labels.at(0) ?? '')
    .sort();
}

describe('usePrintList blank label warning', () => {
  beforeEach(() => {
    resetAllStores();
    localStorage.clear();
    resetCustomBinsCache();
    clearLabelPlateCountCache();
    resetTypeFontsForTest();
    serveTestFonts();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    { tabs: 'engraved tabs', mode: 'text' as const, depth: DEFAULT_BIN_PARAMS.label.depth },
    { tabs: 'swappable plates', mode: 'socket' as const, depth: 14 },
  ])('keeps the warning for a label too long to print on $tabs', async ({ mode, depth }) => {
    const tooLong = 'M3x10 button head cap screws, stainless steel, full thread';
    placeLabelledBins({ ...DEFAULT_BIN_PARAMS.label, enabled: true, mode, depth }, [
      '',
      'M3',
      tooLong,
    ]);

    const { result } = renderHook(() => usePrintList());

    await waitFor(() => expect(warnedLabels(result.current.rows)).toEqual(['', tooLong]));
  });
});
