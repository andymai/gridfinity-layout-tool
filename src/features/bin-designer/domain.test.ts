import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from './constants/defaults';
import en from '@/i18n/locales/en';
import { familyOf } from '@/shared/toolSets/catalog';
import { TOOL_FAMILY_IDS, TOOL_UNITS } from '@/shared/types/toolSet';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { isErr } from '@/core/result';
import { expectOk } from '@/test/testUtils';
import {
  TOOL_SET_PART_NAMES,
  addToolSet,
  estimateStandardBin,
  loadBinDesign,
  prepareBinDesign,
} from './domain';
import { estimatePrint } from './utils/printEstimates';

describe('estimateStandardBin', () => {
  it('estimates the designer default bin at the given size', () => {
    expect(estimateStandardBin({ width: 3, depth: 2, height: 6 })).toEqual(
      estimatePrint({ ...DEFAULT_BIN_PARAMS, width: 3, depth: 2, height: 6 })
    );
  });
});

describe('loadBinDesign', () => {
  it('reads settings as the designer reads a design file', () => {
    const taper = { profile: 'chamfer', bandHeight: 10, left: 6 };
    const read = loadBinDesign({ ...DEFAULT_BIN_PARAMS, overhang: { left: 1, taper } });
    expect(read).toMatchObject({
      overhang: { left: 1, right: 0, taper: { ...taper, right: 0, front: 0, back: 0 } },
    });
  });

  it('refuses a setting of the wrong type', () => {
    const label = { ...DEFAULT_BIN_PARAMS.label, edges: 'x' };
    expect(loadBinDesign({ ...DEFAULT_BIN_PARAMS, label })).toBeNull();
  });
});

describe('prepareBinDesign', () => {
  const change = (base: Record<string, unknown>, path: string, value: unknown) =>
    prepareBinDesign(base, { summary: 'A', target: 'open', set: [{ path, value }] });
  const slide = { ...DEFAULT_BIN_PARAMS.slide, clearanceMm: 2.5 };

  it('refuses a value that makes a valid design not valid', () => {
    const refused = change({ ...DEFAULT_BIN_PARAMS }, 'slide.clearanceMm', 2.5);
    expect(refused).toMatchObject({ kind: 'refused', data: { path: 'slide' } });
  });

  it('changes another setting of a design that has a value over its limit', () => {
    const changed = change({ ...DEFAULT_BIN_PARAMS, slide }, 'width', 3);
    expect(changed).toMatchObject({ kind: 'preview', params: { width: 3, slide } });
  });
});

describe('TOOL_SET_PART_NAMES', () => {
  it('holds the English names of the locale', () => {
    for (const [key, name] of Object.entries(TOOL_SET_PART_NAMES)) expect(name).toBe(en[key]);
  });

  it('names the pockets of each family in each unit system', () => {
    for (const family of TOOL_FAMILY_IDS) {
      const { text } = familyOf(
        family === 'driveSocket' ? { family, drive: '3/8', length: 'standard' } : { family }
      );
      for (const units of TOOL_UNITS) {
        expect(TOOL_SET_PART_NAMES[text.pocket[units]]).toContain('{size}');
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

  const solid = [{ path: 'style', value: 'solid' }];

  it('refuses a bin that is not solid', () => {
    const added = addToolSet(design([{ path: 'width', value: 4 }]), hexKeys);
    expect(isErr(added) && added.error).toContain('Set style to solid');
  });

  it('grows the bin through the design settings and names the parts in English', () => {
    const added = expectOk(addToolSet(design(solid), hexKeys));
    expect(added.room.map((change) => change.path)).toContain('width');
    expect(added.setId).toBe('toolset-1');
    expect(added.pockets).toBe(3);
    const cutouts = added.params.cutouts as { name?: string; toolSetPart?: string }[];
    expect(cutouts.find((cutout) => cutout.toolSetPart === 'pocket:3')?.name).toBe('3 mm hex key');
    expect(cutouts.find((cutout) => cutout.toolSetPart === 'channel')?.name).toBe('Finger channel');
  });

  it('keeps the top of a fill that is held from the floor when the bin grows taller', () => {
    const held = design([...solid, { path: 'cutoutConfig.fillReference', value: 'floor' }]);
    const wrenches: ToolSetSpec = { ...hexKeys, family: 'combinationWrench', sizes: ['19', '24'] };
    const added = expectOk(addToolSet(held, wrenches));
    expect(added.pockets).toBe(2);
    expect(added.room.map((change) => change.path)).toContain('height');
    expect(added.params.cutoutConfig).toEqual(held.cutoutConfig);
  });

  it('takes the next free id beside a set that is there', () => {
    const first = expectOk(addToolSet(design(solid), hexKeys));
    const second = expectOk(addToolSet(first.params, { ...hexKeys, sizes: ['5', '6'] }));
    expect(second.setId).toBe('toolset-2');
    expect(Object.keys(second.params.cutoutToolSets as object)).toEqual(['toolset-1', 'toolset-2']);
  });

  it('takes no id that a cutout of the design starts with', () => {
    const base = design(solid);
    const own = {
      id: 'toolset-1-2',
      shape: 'rectangle',
      x: 2,
      y: 2,
      width: 5,
      height: 5,
      depth: 3,
      rotation: 0,
    };
    const added = expectOk(addToolSet({ ...base, cutouts: [own] }, hexKeys));
    expect(added.setId).toBe('toolset-2');
    const ids = (added.params.cutouts as { id: string }[]).map((cutout) => cutout.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
