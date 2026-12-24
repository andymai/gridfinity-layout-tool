import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  SCENE_HIGHLIGHT,
  SCENE_HIGHLIGHT_ON_BLUE,
  SCENE_HIGHLIGHT_ON_BOTH,
} from '@/shared/utils/color';
import { makeUniformLipCells } from '../types/featureColors';
import { resetAllStores } from '@/test/testUtils';
import { useDesignerStore } from '../store/designer';
import type { FeatureColorConfig } from '../types/featureColors';
import { DEFAULT_PREVIEW_COLOR, savePreviewColor } from './usePreviewColor';
import { useSceneHighlight } from './useSceneHighlight';

const BLUE = '#3b82f6';
const AMBER = '#f59e0b';
const GRAY = '#d4d8dc';

function paint(colors: Partial<FeatureColorConfig>): void {
  const { params, setParam } = useDesignerStore.getState();
  act(() => setParam('featureColors', { ...params.featureColors, ...colors }));
}

describe('useSceneHighlight', () => {
  beforeEach(() => {
    resetAllStores();
    savePreviewColor(DEFAULT_PREVIEW_COLOR);
  });

  it('follows the color picked for the preview', () => {
    const { result } = renderHook(() => useSceneHighlight());
    expect(result.current).toBe(SCENE_HIGHLIGHT);
    act(() => savePreviewColor(BLUE));
    expect(result.current).not.toBe(SCENE_HIGHLIGHT);
  });

  it('follows the part it is drawn over on a bin with several colors', () => {
    savePreviewColor(BLUE);
    paint({ enabled: true, body: '#ef4444', lid: BLUE });
    expect(renderHook(() => useSceneHighlight()).result.current).toBe(SCENE_HIGHLIGHT);
    expect(renderHook(() => useSceneHighlight('lid')).result.current).not.toBe(SCENE_HIGHLIGHT);
  });

  it('avoids a stacking lip only where a mark crosses it', () => {
    const { params, setParam } = useDesignerStore.getState();
    act(() => setParam('base', { ...params.base, stackingLip: true }));
    const lip = { corners: 1, bands: 1, cells: makeUniformLipCells(BLUE) } as const;

    paint({ enabled: true, body: GRAY, lip });
    expect(renderHook(() => useSceneHighlight()).result.current).toBe(SCENE_HIGHLIGHT);
    expect(renderHook(() => useSceneHighlight('lip')).result.current).toBe(SCENE_HIGHLIGHT_ON_BLUE);

    paint({ enabled: true, body: AMBER, lip });
    expect(renderHook(() => useSceneHighlight('lip')).result.current).toBe(SCENE_HIGHLIGHT_ON_BOTH);

    act(() => setParam('base', { ...params.base, stackingLip: false }));
    expect(renderHook(() => useSceneHighlight('lip')).result.current).toBe(SCENE_HIGHLIGHT);
  });

  it('ignores a lip color that the active grid does not use', () => {
    const { params, setParam } = useDesignerStore.getState();
    act(() => setParam('base', { ...params.base, stackingLip: true }));
    const cells = { ...makeUniformLipCells(GRAY), 'lip:backRight:3': BLUE };
    paint({ enabled: true, body: GRAY, lip: { corners: 1, bands: 1, cells } });
    expect(renderHook(() => useSceneHighlight('lip')).result.current).toBe(SCENE_HIGHLIGHT);
  });

  it('avoids the color of dividers, scoops, label tabs and an accent band', () => {
    for (const part of ['dividers', 'scoop', 'labelTab'] as const) {
      paint({
        enabled: true,
        body: GRAY,
        dividers: GRAY,
        scoop: GRAY,
        labelTab: GRAY,
        [part]: BLUE,
      });
      expect(renderHook(() => useSceneHighlight(part)).result.current).toBe(
        SCENE_HIGHLIGHT_ON_BLUE
      );
    }
    paint({ enabled: true, topAccent: { enabled: true, heightMm: 2, color: BLUE } });
    expect(renderHook(() => useSceneHighlight()).result.current).toBe(SCENE_HIGHLIGHT_ON_BLUE);
  });
});
