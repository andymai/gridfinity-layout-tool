import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import { resolveConstraints } from '@/shared/constraints';
import type { BinParams } from '@/shared/types/bin';
import type { CutoutTarget } from '@/features/bin-designer/types/uiState';
import { cutoutEditorShows } from './cutoutEditorShows';

const shows = (cutoutTarget: CutoutTarget, style: BinParams['style'], open = true): boolean =>
  cutoutEditorShows({
    params: { ...DEFAULT_BIN_PARAMS, style },
    ui: { cutoutEditorOpen: open, cutoutTarget },
  });

describe('cutoutEditorShows', () => {
  it('shows each board only on the body its shapes build on', () => {
    expect(shows('bin', 'solid')).toBe(true);
    expect(shows('bin', 'standard')).toBe(false);
    expect(shows('raised', 'standard')).toBe(true);
    expect(shows('raised', 'solid')).toBe(false);
    expect(shows('lid', 'standard')).toBe(true);
    expect(shows('lid', 'solid')).toBe(true);
  });

  it('shows nothing while the editor is closed', () => {
    expect(shows('lid', 'standard', false)).toBe(false);
  });
});

describe('the raised board under a floor pattern', () => {
  const store = () => useDesignerStore.getState();
  const toggleFloorPattern = (enabled: boolean): void => {
    store().setParams(
      resolveConstraints(store().params, { feature: 'floorPattern', enabled }).params
    );
  };

  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  it('hides the open board when Undo turns the pattern back on, and Redo shows it', () => {
    toggleFloorPattern(true);
    toggleFloorPattern(false);
    store().setCutoutEditorOpen(true, 'raised');
    expect(cutoutEditorShows(store())).toBe(true);

    store().undo();
    expect(store().params.floorPattern?.enabled).toBe(true);
    expect(cutoutEditorShows(store())).toBe(false);
    expect(store().ui.cutoutEditorOpen).toBe(true);

    store().redo();
    expect(cutoutEditorShows(store())).toBe(true);
  });

  it('shows the board for a list that already builds over the pattern', () => {
    store().setCutoutEditorOpen(true, 'raised');
    store().addCutout({
      id: 'p',
      shape: 'circle',
      x: 10,
      y: 10,
      width: 8,
      depth: 8,
      cutDepth: 10,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    });
    useDesignerStore.setState((s) => ({
      params: { ...s.params, floorPattern: { enabled: true, pattern: 'round', scale: 0.5 } },
    }));
    expect(cutoutEditorShows(store())).toBe(true);
  });
});
