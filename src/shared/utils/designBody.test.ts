import { describe, expect, it } from 'vitest';
import { createInitialContext } from '@/features/generation/worker/generators/pipeline/context';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BaseConfig, BinParams } from '@/shared/types/bin';
import { designBody } from './designBody';

const withBase = (base: Partial<BaseConfig>): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  base: { ...DEFAULT_BIN_PARAMS.base, ...base },
});

describe('designBody', () => {
  it.each<[string, BinParams]>([
    ['socketed bin', DEFAULT_BIN_PARAMS],
    ['low-profile bin', withBase({ lowProfile: true })],
    ['flat bin', withBase({ style: 'flat' })],
    ['nesting bin', withBase({ style: 'lid' })],
    ['base alone', withBase({ tile: true })],
    ['bin with a collar', { ...DEFAULT_BIN_PARAMS, extraWallHeightMm: 8 }],
    ['bin with thick walls', { ...DEFAULT_BIN_PARAMS, wallThickness: 2 }],
  ])('spans what the worker builds for a %s', (_name, params) => {
    const { dimensions } = createInitialContext(params);
    const body = designBody(params);
    expect(body.baseMm).toBeCloseTo(dimensions.baseOffsetZ, 9);
    expect(body.baseMm + body.heightMm).toBeCloseTo(dimensions.wallTopZ, 9);
  });
});
