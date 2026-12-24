import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { SCENE_HIGHLIGHT } from '@/shared/utils/color';
import { resetAllStores } from '@/test/testUtils';
import { useDesignerStore } from '../store/designer';
import { DEFAULT_PREVIEW_COLOR, savePreviewColor } from './usePreviewColor';
import { useSceneHighlight } from './useSceneHighlight';

const BLUE = '#3b82f6';

function paint(colors: { enabled: boolean; body?: string; lid?: string }): void {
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
});
