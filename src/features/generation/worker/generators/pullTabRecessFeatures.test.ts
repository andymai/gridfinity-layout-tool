// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { loadTestFonts } from '@/test/loadTestFonts';
import { initBrepjs } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import { createInitialContext } from '@/features/generation/worker/generators/pipeline/context';
import type { PipelineContext } from '@/features/generation/worker/generators/pipeline/types';
import {
  pullTabBackRecessFeature,
  pullTabRecessFeature,
} from '@/features/generation/worker/generators/pullTabRecessFeatures';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import type { TextMode } from '@/shared/types/bin';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
}, 30_000);

function context(text: string, mode: TextMode, backRecess = false): PipelineContext {
  return createInitialContext({
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 4,
    textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, mode, anchor: 'center' },
    pullTab: { ...DEFAULT_PULL_TAB, enabled: true, recessHeight: 40, backRecess },
    surfaceText: { walls: { front: text }, wallFaces: { front: 'inside' } },
  });
}

describe('pull tab recess features', () => {
  it('keys the recess on raised text, which it leaves wall under, and not on engraved text', () => {
    const key = (text: string, mode: TextMode): string =>
      pullTabRecessFeature.cacheKey(context(text, mode));
    expect(key('LIT', 'emboss')).not.toBe(key('NUTS', 'emboss'));
    expect(key('LIT', 'engrave')).toBe(key('NUTS', 'engrave'));
  });

  it('builds the back recess only when the tab has one', () => {
    expect(pullTabBackRecessFeature.shouldBuild(context('LIT', 'engrave'))).toBe(false);
    expect(pullTabBackRecessFeature.shouldBuild(context('LIT', 'engrave', true))).toBe(true);
  });
});
