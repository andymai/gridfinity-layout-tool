import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from './constants/defaults';
import en from '@/i18n/locales/en';
import { TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { TOOL_FAMILY_IDS, TOOL_UNITS } from '@/shared/types/toolSet';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { TOOL_SET_PART_NAMES, addToolSet, estimateStandardBin, prepareBinDesign } from './domain';
import { estimatePrint } from './utils/printEstimates';

describe('estimateStandardBin', () => {
  it('estimates the designer default bin at the given size', () => {
    expect(estimateStandardBin({ width: 3, depth: 2, height: 6 })).toEqual(
      estimatePrint({ ...DEFAULT_BIN_PARAMS, width: 3, depth: 2, height: 6 })
    );
  });
});

describe('TOOL_SET_PART_NAMES', () => {
  it('holds the English names of the locale', () => {
    for (const [key, name] of Object.entries(TOOL_SET_PART_NAMES)) expect(name).toBe(en[key]);
  });

  it('names the pockets of each family in each unit system', () => {
    for (const family of TOOL_FAMILY_IDS) {
      for (const units of TOOL_UNITS) {
        expect(TOOL_SET_PART_NAMES[TOOL_FAMILIES[family].text.pocket[units]]).toContain('{size}');
      }
    }
  });
});

describe('addToolSet', () => {
  const hexKeys: ToolSetSpec = {
    family: 'hexKey',
    units: 'metric',
    sizes: ['2', '3', '4'],
    style: 'flat',
    clearanceMm: 0.4,
    labelSizeMm: 5,
    fingerChannel: true,
  };

  function design(set: { path: string; value: unknown }[]): Record<string, unknown> {
    const prepared = prepareBinDesign(null, { summary: 'A', target: 'new', name: 'A', set });
    if (prepared.kind !== 'preview') throw new Error('expected a design');
    return prepared.params;
  }

  it('refuses a bin that is not solid', () => {
    const added = addToolSet(design([{ path: 'width', value: 4 }]), hexKeys);
    expect(added).toMatchObject({ kind: 'refused' });
    expect(added.kind === 'refused' && added.reason).toContain('Set style to solid');
  });

  it('grows the bin through the design settings and names the parts in English', () => {
    const added = addToolSet(design([{ path: 'style', value: 'solid' }]), hexKeys);
    if (added.kind !== 'placed') throw new Error(`expected a placed set, got ${added.reason}`);
    expect(added.room.map((change) => change.path)).toContain('width');
    expect(added.setId).toBe('toolset-1');
    expect(added.pockets).toBe(3);
    const cutouts = added.params.cutouts as { name?: string; toolSetPart?: string }[];
    expect(cutouts.find((cutout) => cutout.toolSetPart === 'pocket:3')?.name).toBe('3 mm hex key');
    expect(cutouts.find((cutout) => cutout.toolSetPart === 'channel')?.name).toBe('Finger channel');
  });

  it('keeps a fill that is held from the floor as deep as the set needs', () => {
    const held = design([
      { path: 'style', value: 'solid' },
      { path: 'cutoutConfig.fillReference', value: 'floor' },
    ]);
    const wrenches: ToolSetSpec = { ...hexKeys, family: 'combinationWrench', sizes: ['19', '24'] };
    const added = addToolSet(held, wrenches);
    if (added.kind !== 'placed') throw new Error(`expected a placed set, got ${added.reason}`);
    expect(added.pockets).toBe(2);
  });

  it('takes the next free id beside a set that is there', () => {
    const first = addToolSet(design([{ path: 'style', value: 'solid' }]), hexKeys);
    if (first.kind !== 'placed') throw new Error('expected a placed set');
    const second = addToolSet(first.params, { ...hexKeys, sizes: ['5', '6'] });
    if (second.kind !== 'placed') throw new Error(`expected a placed set, got ${second.reason}`);
    expect(second.setId).toBe('toolset-2');
    expect(Object.keys(second.params.cutoutToolSets as object)).toEqual(['toolset-1', 'toolset-2']);
  });
});
