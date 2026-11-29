import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store';
import { gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import { useBaseplatePageStore } from '@/features/baseplate/store/baseplatePageStore';
import type { BaseplateTiling } from '@/features/baseplate/types/tiling';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { CheckUnavailable } from '@/features/ask-ai/adapter';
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
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        printBedSize: mm(100),
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          splitOverride: { cols: [gridUnits(4)], rows: [gridUnits(3)] },
        },
      },
    }));
    const findings = checkBaseplate();
    expect(findings[0]).toMatchObject({ code: 'pieceOverBed', severity: 'problem', count: 1 });
    expect(findings[1]).toEqual({ code: 'plateOverDrawer', severity: 'problem', mm: 8 });
  });

  it('has nothing to check without a layout of the reader', async () => {
    useLayoutStore.setState({ activeLayoutId: null });
    await expect(baseplateAdapter.check?.()).rejects.toBeInstanceOf(CheckUnavailable);
  });

  it('checks the live settings while a preview shows other ones', () => {
    useBaseplatePageStore.setState({
      tiling: { bedOverages: [] } as unknown as BaseplateTiling,
      previewParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(0) },
    });
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        printBedSize: mm(100),
        baseplateParams: {
          ...DEFAULT_BASEPLATE_PARAMS,
          splitOverride: { cols: [gridUnits(4)], rows: [gridUnits(3)] },
        },
      },
    }));
    expect(checkBaseplate()).toContainEqual(expect.objectContaining({ code: 'pieceOverBed' }));
  });

  it('previews the change on the settings as they are now', () => {
    useLayoutStore.setState((state) => ({
      layout: {
        ...state.layout,
        baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingRight: mm(7) },
      },
    }));
    baseplateAdapter.preview?.({
      id: 'b',
      kind: 'change',
      title: 'Magnets',
      preview: null,
      data: {
        tool: 'baseplate',
        input: { summary: 'Magnets', set: [{ path: 'magnetHoles', value: true }] },
        layoutId: 'desk',
        changes: [],
        params: { ...DEFAULT_BASEPLATE_PARAMS, magnetHoles: true },
      },
      unavailable: false,
    });
    expect(useBaseplatePageStore.getState().previewParams).toMatchObject({
      magnetHoles: true,
      paddingRight: 7,
    });
  });

  it('shows a preview only on the layout that the change was for', () => {
    const params = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(4) };
    baseplateAdapter.preview?.({
      id: 'b',
      kind: 'change',
      title: 'Pad',
      preview: null,
      data: { tool: 'baseplate', input: {}, layoutId: 'garage', changes: [], params },
      unavailable: false,
    });
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });

  it('previews proposed settings on the baseplate page, and ends the preview', () => {
    const params = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(4) };
    baseplateAdapter.preview?.({
      id: 'b',
      kind: 'change',
      title: 'Pad',
      preview: null,
      data: {
        tool: 'baseplate',
        input: { summary: 'Pad', set: [{ path: 'paddingLeft', value: 4 }] },
        layoutId: 'desk',
        changes: [],
        params,
      },
      unavailable: false,
    });
    expect(useBaseplatePageStore.getState().previewParams).toMatchObject({ paddingLeft: 4 });
    baseplateAdapter.clearPreview?.();
    expect(useBaseplatePageStore.getState().previewParams).toBeNull();
  });
});
