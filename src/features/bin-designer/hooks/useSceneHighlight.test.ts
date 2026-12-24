import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingsStore } from '@/core/store/settings';
import { setAppearancePreview } from '@/shared/hooks/appearancePreview';
import { SCENE_HIGHLIGHT, SCENE_HIGHLIGHT_ON_BLUE } from '@/shared/utils/sceneHighlight';
import { resetAllStores } from '@/test/testUtils';
import { useDesignerStore } from '../store/designer';
import type { BinParams } from '../types';
import { makeUniformLipCells } from '../types/featureColors';
import { DEFAULT_PREVIEW_COLOR, savePreviewColor } from './usePreviewColor';
import { useSceneHighlight, useSceneWarning } from './useSceneHighlight';

const BLUE = '#3b82f6';
const GRAY = '#d4d8dc';

type FeatureColors = BinParams['featureColors'];

const PLAIN: Partial<FeatureColors> = {
  ...{ body: GRAY, labelTab: GRAY, base: GRAY, scoop: GRAY, dividers: GRAY, text: GRAY, lid: GRAY },
  lip: { corners: 1, bands: 1, cells: makeUniformLipCells(GRAY) },
};

function paint(colors: Partial<FeatureColors>): void {
  const { params, setParam } = useDesignerStore.getState();
  act(() => setParam('featureColors', { ...params.featureColors, ...PLAIN, ...colors }));
}

const shown = (): string => renderHook(() => useSceneHighlight()).result.current;

describe('useSceneHighlight', () => {
  beforeEach(() => {
    resetAllStores();
    savePreviewColor(DEFAULT_PREVIEW_COLOR);
  });

  it('follows the color picked for the preview', () => {
    const { result } = renderHook(() => useSceneHighlight());
    expect(result.current).toBe(SCENE_HIGHLIGHT);
    act(() => savePreviewColor(BLUE));
    expect(result.current).toBe(SCENE_HIGHLIGHT_ON_BLUE);
  });

  it('follows a backdrop that Ask AI shows before it is applied', () => {
    const { result } = renderHook(() => useSceneHighlight());
    act(() => setAppearancePreview({ previewBackground: BLUE }));
    expect(result.current).toBe(SCENE_HIGHLIGHT_ON_BLUE);
    act(() => setAppearancePreview(null));
    expect(result.current).toBe(SCENE_HIGHLIGHT);
  });

  it('stands out from parts that keep the preview color on a bin with several colors', () => {
    savePreviewColor(BLUE);
    paint({ enabled: true });
    expect(shown()).toBe(SCENE_HIGHLIGHT_ON_BLUE);
  });

  it.each<[string, Partial<FeatureColors>]>([
    ['body', { body: BLUE }],
    ['label tab', { labelTab: BLUE }],
    ['dividers', { dividers: BLUE }],
    ['scoop', { scoop: BLUE }],
    ['lid', { lid: BLUE }],
    ['lip', { lip: { corners: 1, bands: 1, cells: makeUniformLipCells(BLUE) } }],
    ['accent band', { topAccent: { enabled: true, heightMm: 2, color: BLUE } }],
  ])('stands out from a blue %s', (_part, colors) => {
    paint({ enabled: true, ...colors });
    expect(shown()).toBe(SCENE_HIGHLIGHT_ON_BLUE);
  });

  it('stands out from a blue compartment, and from the body behind it', () => {
    const { params, setParam } = useDesignerStore.getState();
    paint({ enabled: false });
    act(() => setParam('compartments', { ...params.compartments, compartmentColors: [BLUE] }));
    expect(shown()).toBe(SCENE_HIGHLIGHT_ON_BLUE);

    act(() => setParam('compartments', { ...params.compartments, compartmentColors: [GRAY] }));
    paint({ enabled: false, body: BLUE });
    expect(shown()).toBe(SCENE_HIGHLIGHT_ON_BLUE);
  });

  it('has a warning that stands out from a red bin', () => {
    const { result } = renderHook(() => useSceneWarning());
    const usual = result.current;
    act(() => savePreviewColor('#ef4444'));
    expect(result.current).not.toBe(usual);
  });

  it('stands out from a blue backdrop', () => {
    act(() => useSettingsStore.getState().updateSetting('previewBackground', '#3d5a80'));
    expect(shown()).toBe(SCENE_HIGHLIGHT_ON_BLUE);
  });
});
