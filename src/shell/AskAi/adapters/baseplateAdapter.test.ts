import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store';
import { gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import type { BaseplateTiling } from '@/features/baseplate/types/tiling';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { baseplateAdapter, checkBaseplate } from './baseplateAdapter';

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState({ tiling: null, previewParams: null });
  useLayoutStore.setState({
    layout: createTestLayout({
      drawer: {
        width: gridUnits(4),
        depth: gridUnits(3),
        height: heightUnits(12),
        measuredMm: { width: 160, depth: 126 },
      },
      baseplateParams: DEFAULT_BASEPLATE_PARAMS,
    }),
    activeLayoutId: layoutId('desk'),
  });
});

describe('the baseplate adapter', () => {
  it('finds pieces past the print bed and a plate past the measured drawer', () => {
    useBaseplatePageStore.setState({
      tiling: {
        bedOverages: [{ label: 'A1', overWidthMm: 12, overDepthMm: 0 }],
      } as unknown as BaseplateTiling,
    });
    expect(checkBaseplate()).toEqual([
      { code: 'pieceOverBed', severity: 'problem', count: 1, names: ['A1'] },
      { code: 'plateOverDrawer', severity: 'problem', mm: 8 },
    ]);
  });

  it('previews proposed settings on the baseplate page, and ends the preview', () => {
    const params = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(4) };
    baseplateAdapter.preview?.({
      id: 'b',
      kind: 'change',
      title: 'Pad',
      preview: null,
      data: { tool: 'baseplate', input: {}, layoutId: 'desk', changes: [], params },
      unavailable: false,
    });
    expect(useBaseplatePageStore.getState().previewParams).toBe(params);
    baseplateAdapter.clearPreview?.();
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });
});
