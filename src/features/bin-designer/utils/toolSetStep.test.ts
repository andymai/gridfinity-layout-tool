import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams, ToolSetSpec } from '../types';
import { afterCutoutWrite, toolSetStep } from './toolSetStep';

const solid: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
};

const hexKeys: ToolSetSpec = {
  family: 'hexKey',
  units: 'metric',
  sizes: ['2', '3', '4'],
  style: 'flat',
  clearanceMm: 0.4,
  labelSizeMm: 5,
  fingerChannel: true,
};

const options = (): Parameters<typeof toolSetStep>[2] => {
  let part = 0;
  return {
    setId: 'S',
    partId: () => `S-${(part += 1)}`,
    names: { pocket: (size) => `${size} key`, channel: 'Channel' },
    printBedSize: 256,
    printBedDepth: undefined,
    halfGridMode: false,
  };
};

function grown(design: BinParams): BinParams {
  const step = toolSetStep(design, hexKeys, options());
  if (step.kind !== 'grow') throw new Error(`expected a grow step, got ${step.kind}`);
  return {
    ...design,
    ...(step.size ?? {}),
    ...(step.height === null ? {} : { height: step.height }),
  };
}

describe('toolSetStep', () => {
  it('gives the size to grow to and leaves the design as it is', () => {
    const step = toolSetStep(solid, hexKeys, options());
    expect(step.kind).toBe('grow');
    expect(step).toMatchObject({ fillHeld: false, topOffset: solid.cutoutConfig.topOffset });
    expect(solid.cutouts).toEqual([]);
  });

  it('places the parts with the given ids and keeps the recipe', () => {
    const step = toolSetStep(grown(solid), hexKeys, options());
    if (step.kind !== 'placed') throw new Error(`expected a placed step, got ${step.kind}`);
    const { cutouts, cutoutToolSets } = step.params;
    expect(cutoutToolSets).toEqual({ S: hexKeys });
    expect(cutouts.map((cutout) => cutout.id)).toEqual(cutouts.map((_, i) => `S-${i + 1}`));
    expect(cutouts.filter((cutout) => cutout.toolSetPart?.startsWith('pocket:'))).toHaveLength(3);
    expect(cutouts.every((cutout) => cutout.parentGroups?.includes('S') === true)).toBe(true);
    expect(new Set(cutouts.map((cutout) => cutout.zIndex)).size).toBe(cutouts.length);
    expect(step.channelDropped).toBe(false);
  });

  it('puts a second set above the first in the stack and beside it on the floor', () => {
    const first = toolSetStep(grown(solid), hexKeys, options());
    if (first.kind !== 'placed') throw new Error('expected a placed step');
    const again = { ...options(), setId: 'T', partId: () => `T-${Math.random()}` };
    const roomy = { ...first.params, width: 6, depth: 6 };
    const second = toolSetStep(roomy, hexKeys, again);
    if (second.kind !== 'placed') throw new Error(`expected a placed step, got ${second.kind}`);
    const top = Math.max(...first.params.cutouts.map((cutout) => cutout.zIndex ?? 0));
    const added = second.params.cutouts.slice(first.params.cutouts.length);
    expect(added.every((cutout) => (cutout.zIndex ?? 0) > top)).toBe(true);
    const right = Math.max(...first.params.cutouts.map((cutout) => cutout.x + cutout.width));
    const back = Math.max(...first.params.cutouts.map((cutout) => cutout.y + cutout.depth));
    const beside = added.every((cutout) => cutout.x >= right);
    const behind = added.every((cutout) => cutout.y >= back);
    expect(beside || behind).toBe(true);
    expect(Object.keys(second.params.cutoutToolSets ?? {})).toEqual(['S', 'T']);
  });

  it('gives empty for sizes that the catalog does not hold', () => {
    expect(toolSetStep(solid, { ...hexKeys, sizes: ['99'] }, options())).toEqual({ kind: 'empty' });
  });
});

describe('afterCutoutWrite', () => {
  it('drops the recipe of a set that has no part left', () => {
    const step = toolSetStep(grown(solid), hexKeys, options());
    if (step.kind !== 'placed') throw new Error('expected a placed step');
    const emptied = afterCutoutWrite(step.params, { ...step.params, cutouts: [] });
    expect(emptied.cutoutToolSets ?? {}).toEqual({});
  });

  it('takes the part from a pocket that left its set', () => {
    const step = toolSetStep(grown(solid), hexKeys, options());
    if (step.kind !== 'placed') throw new Error('expected a placed step');
    const [first, ...rest] = step.params.cutouts;
    if (first === undefined) throw new Error('expected a part');
    const loose = { ...first, parentGroups: [] };
    const after = afterCutoutWrite(step.params, { ...step.params, cutouts: [loose, ...rest] });
    expect(after.cutouts[0]?.toolSetPart).toBeUndefined();
    expect(after.cutouts[1]?.toolSetPart).toBe(rest[0]?.toolSetPart);
  });
});
