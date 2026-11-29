import { describe, it, expect } from 'vitest';
import type { GenerationBridge } from '@/shared/generation/bridge';
import { MAX_TIMEOUT_MS, PREVIEW_TIMEOUT_SAFETY } from '@/shared/generation/bridge';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { buildsDraftOnly, draftBridgeFor, exactTimeoutFloorMs } from './buildPolicy';

const draft = { isDestroyed: false } as GenerationBridge;

describe('build policy', () => {
  it('leaves the draft kernel out of a rounded rim with no stacking lip', () => {
    const rounded = {
      ...DEFAULT_BIN_PARAMS,
      base: { ...DEFAULT_BIN_PARAMS.base, rimFillet: true, stackingLip: false },
    };
    expect(draftBridgeFor(rounded, draft)).toBeNull();
    expect(draftBridgeFor(DEFAULT_BIN_PARAMS, draft)).toBe(draft);
    expect(
      draftBridgeFor(DEFAULT_BIN_PARAMS, { isDestroyed: true } as GenerationBridge)
    ).toBeNull();
    expect(draftBridgeFor(DEFAULT_BIN_PARAMS, null)).toBeNull();
  });

  it('keeps the draft as the final mesh only past the preview ceiling, with a draft to show', () => {
    expect(buildsDraftOnly(MAX_TIMEOUT_MS + 1, draft)).toBe(true);
    expect(buildsDraftOnly(MAX_TIMEOUT_MS, draft)).toBe(false);
    expect(buildsDraftOnly(null, draft), 'no estimate is not a heavy design').toBe(false);
    expect(buildsDraftOnly(MAX_TIMEOUT_MS + 1, null)).toBe(false);
  });

  it('raises the timeout floor with the estimate', () => {
    expect(exactTimeoutFloorMs(null)).toBe(0);
    expect(exactTimeoutFloorMs(1000)).toBe(1000 * PREVIEW_TIMEOUT_SAFETY);
  });
});
