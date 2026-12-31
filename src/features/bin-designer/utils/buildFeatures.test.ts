import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { DEFAULT_WALL_LABEL_SLOTS } from '@/shared/utils/wallLabelSlotPlan';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams } from '../types';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import {
  buildCulprits,
  culpritOff,
  featureLabelKey,
  withCulpritOff,
  withEveryCulpritOff,
} from './buildFeatures';
import type { BuildCulprit, BuildFeatureId } from './buildFeatures';

const base = DEFAULT_BIN_PARAMS;

const ON: Record<BuildFeatureId, Partial<BinParams>> = {
  lid: { lid: { ...base.lid, enabled: true } },
  slide: { slide: { ...base.slide, enabled: true } },
  slant: { slant: { angleDeg: 10, side: 'front' } },
  lowFront: { lowFront: { side: 'front', heightMm: 5, angleDeg: 45 } },
  overhang: { overhang: { left: 4, right: 0, front: 0, back: 0 } },
  interiorFillet: { interiorFilletMm: 2 },
  wallPattern: { wallPattern: { ...base.wallPattern, enabled: true } },
  floorPattern: base.floorPattern ? { floorPattern: { ...base.floorPattern, enabled: true } } : {},
  wallTexture: { wallTexture: { pattern: 'diamond' } },
  floorTexture: { floorTexture: { pattern: 'diamond' } },
  lidTexture: {
    lid: { ...base.lid, enabled: true, topThicknessMm: 2, texture: { pattern: 'diamond' } },
  },
  handles: { handles: { ...base.handles, enabled: true } },
  wallCutouts: { walls: { ...base.walls, enabled: true } },
  scoop: { scoop: { ...base.scoop, enabled: true } },
  labelTabs: { label: { ...base.label, enabled: true } },
  pullTab: { pullTab: { ...DEFAULT_PULL_TAB, enabled: true } },
  knifeRest: { knifeRest: { enabled: true } },
  wallLabelSlots: { wallLabelSlots: { ...DEFAULT_WALL_LABEL_SLOTS, enabled: true } },
  detachableFeet: { base: { ...base.base, feet: 'detachable' } },
  lightweight: { base: { ...base.base, lightweight: true } },
};

const plain: BinParams = {
  ...base,
  lid: { ...base.lid, enabled: false },
  label: { ...base.label, enabled: false },
  scoop: { ...base.scoop, enabled: false },
  handles: { ...base.handles, enabled: false },
  walls: { ...base.walls, enabled: false },
  wallPattern: { ...base.wallPattern, enabled: false },
  cutouts: [],
};

const pocket = (id: string, hidden = false) => ({
  ...createDefaultCutout(id, 'rectangle', 10, 10, 10, 10),
  hidden,
});

describe('buildCulprits', () => {
  it('lists nothing for a design with no feature on', () => {
    expect(buildCulprits(plain)).toEqual([]);
  });

  it.each(Object.entries(ON) as [BuildFeatureId, Partial<BinParams>][])(
    'finds %s on, and its fix turns it off and nothing else',
    (id, on) => {
      const params = { ...plain, ...on };
      const host: BuildCulprit[] = id === 'lidTexture' ? [{ kind: 'feature', id: 'lid' }] : [];
      expect(buildCulprits(params)).toEqual([{ kind: 'feature', id }, ...host]);
      const fixed = withCulpritOff(params, { kind: 'feature', id });
      expect(buildCulprits(fixed)).toEqual(host);
    }
  );

  it('lists the features first, then each pocket that cuts, and skips a hidden one', () => {
    const params = {
      ...plain,
      ...ON.handles,
      cutouts: [pocket('a'), pocket('b', true), pocket('c')],
    };
    expect(buildCulprits(params)).toEqual([
      { kind: 'feature', id: 'handles' },
      { kind: 'pocket', id: 'a' },
      { kind: 'pocket', id: 'c' },
    ]);
  });

  it('hides only the one pocket that it fixes', () => {
    const params = { ...plain, cutouts: [pocket('a'), pocket('c')] };
    const off = culpritOff(params, { kind: 'pocket', id: 'c' });
    expect(off.cutouts?.map((c) => [c.id, c.hidden])).toEqual([
      ['a', false],
      ['c', true],
    ]);
  });

  it('turns every culprit off at once, two base settings included', () => {
    const params = {
      ...plain,
      ...ON.handles,
      ...ON.lid,
      base: { ...base.base, feet: 'detachable' as const, lightweight: true },
      cutouts: [pocket('a')],
    };
    const culprits = buildCulprits(params);
    expect(culprits).toHaveLength(5);
    expect(buildCulprits(withEveryCulpritOff(params, culprits))).toEqual([]);
  });
});

describe('the fix of a feature that the panel removes', () => {
  it('drops the fillet radius, as the panel does', () => {
    const fixed = withCulpritOff(
      { ...plain, ...ON.interiorFillet },
      { kind: 'feature', id: 'interiorFillet' }
    );
    expect(JSON.parse(JSON.stringify(fixed))).not.toHaveProperty('interiorFilletMm');
  });

  it('drops the feet keys, pin size included, as the panel does', () => {
    const feet = {
      ...plain,
      base: { ...base.base, feet: 'detachable' as const, feetPinDiameter: 5 },
    };
    const fixed = withCulpritOff(feet, { kind: 'feature', id: 'detachableFeet' });
    expect('feet' in fixed.base).toBe(false);
    expect('feetPinDiameter' in fixed.base).toBe(false);
  });
});

describe('a stored slant that a slide blocks', () => {
  const blocked: BinParams = {
    ...plain,
    ...ON.slide,
    ...ON.slant,
    base: { ...base.base, stackingLip: true },
  };

  it('is no culprit while the slide blocks it', () => {
    expect(resolveSlant(blocked)).toBeNull();
    expect(buildCulprits(blocked)).toEqual([{ kind: 'feature', id: 'slide' }]);
  });

  it('comes back with the slide off, and the store drops the lip with it, as the fix writes', () => {
    const fixed = withCulpritOff(blocked, { kind: 'feature', id: 'slide' });
    expect(resolveSlant(fixed)).not.toBeNull();
    expect(fixed.base.stackingLip).toBe(false);
  });

  it('stays off in the build with every culprit off', () => {
    const bare = withEveryCulpritOff(blocked, buildCulprits(blocked));
    expect(bare.slant).toBeUndefined();
    expect(bare.slide.enabled).toBe(false);
    expect(bare.base.stackingLip, 'the base that the maker set').toBe(true);
  });
});

describe('featureLabelKey', () => {
  it('names each feature with a key that exists', () => {
    const keys: Record<string, string> = en;
    for (const id of Object.keys(ON) as BuildFeatureId[]) {
      expect(keys[featureLabelKey(id)], id).toEqual(expect.any(String));
    }
  });
});
