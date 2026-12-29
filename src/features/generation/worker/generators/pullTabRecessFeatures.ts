import { compactKey, stableSerialize } from '@/features/generation/worker/generators/cacheKeyUtils';
import type { FeatureBuilder } from '@/features/generation/worker/generators/pipeline/featureBuilder';
import type { PipelineContext } from '@/features/generation/worker/generators/pipeline/types';
import {
  buildPullTabRecess,
  pullTabWallCommon,
  sitePlans,
} from '@/features/generation/worker/generators/pullTabBuilder';
import {
  keepWallUnderText,
  raisedTextOverRecess,
} from '@/features/generation/worker/generators/wallTextBuilder';

const recessCommon = {
  ...pullTabWallCommon,
  cacheKey: (ctx: PipelineContext): string =>
    compactKey(stableSerialize([pullTabWallCommon.cacheKey(ctx), ...raisedTextOverRecess(ctx)])),
};

export const pullTabRecessFeature: FeatureBuilder = {
  ...recessCommon,
  name: 'pullTabRecess',
  target: 'cut',
  build: (ctx) => {
    const pocket = keepWallUnderText(ctx, buildPullTabRecess(ctx), 'inside');
    return pocket ? [pocket] : null;
  },
};

export const pullTabBackRecessFeature: FeatureBuilder = {
  ...recessCommon,
  name: 'pullTabBackRecess',
  target: 'cut',
  shouldBuild: (ctx) => sitePlans(ctx, 'walls').some((p) => p.backRecess),
  build: (ctx) => {
    const pocket = keepWallUnderText(ctx, buildPullTabRecess(ctx, true), 'outside');
    return pocket ? [pocket] : null;
  },
};
