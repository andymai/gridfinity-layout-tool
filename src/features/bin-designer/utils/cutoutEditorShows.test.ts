import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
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
