import { beforeEach, describe, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { MIN_CUTOUT_SIZE } from '@/features/bin-designer/components/panel/CutoutsSection/geometryResize';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { TEXT_MAX_LENGTH } from '@/features/bin-designer/types/text';
import type { Cutout } from '@/features/bin-designer/types';
import { CUTOUT_CHANGE_LIMITS, PROPOSE_CUTOUT_CHANGES } from '@/agent/contract';
import { resetAllStores } from '@/test/testUtils';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { cutoutRules } from './cutoutRules';
import { DESIGN_RULES } from './designerChanges';
import { PROPOSE_CUTOUT_CHANGES as NAMED_IN_ADAPTER } from './designerAdapter';

type Settings = Record<string, unknown>;

const pocket = (id: string, extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout(id, 'rectangle', 5, 5, 10, 10),
  ...extra,
});
const params = (): Settings => useDesignerStore.getState().params as unknown as Settings;

beforeEach(() => {
  resetAllStores();
  useDesignerStore.getState().setParams({
    ...DEFAULT_BIN_PARAMS,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    // A tool set S: one generated part and two shapes of the reader's own in its group.
    cutouts: [
      pocket('a', { groupId: 'S', toolSetPart: 'pocket:10' }),
      pocket('b', { groupId: 'S' }),
      pocket('c', { groupId: 'S' }),
      pocket('d', { groupId: 'g' }),
      pocket('e', { groupId: 'g' }),
      pocket('m', { shape: 'mesh', meshId: 'asset' }),
    ],
    cutoutGroupNames: { S: 'Wrenches', g: 'Pair' },
    cutoutToolSets: {
      S: {
        family: 'combinationWrench',
        units: 'metric',
        sizes: ['10'],
        style: 'flat',
        clearanceMm: 0.5,
        labelSizeMm: 0,
      },
    },
    meshAssets: { asset: { sizeMm: [10, 10, 5], outlines: [] } },
  } as never);
});

describe('cutoutRules', () => {
  it('removes a pocket as the store does: a group of one dissolves, and unused names, sets and models go', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const steps = ['a', 'd', 'm'];
    const viaRules = steps.reduce((design, id) => rules.remove(design, id), params());
    for (const id of steps) useDesignerStore.getState().removeCutout(id);
    const store = params();
    for (const key of ['cutouts', 'cutoutGroupNames', 'cutoutToolSets', 'meshAssets']) {
      expect(viaRules[key], key).toEqual(store[key]);
    }
    // The set lost its last part, so its recipe went; the model went with its pocket.
    expect(store.cutoutToolSets).toBeUndefined();
    expect(store.meshAssets).toBeUndefined();
  });

  it('updates and adds a pocket as the store does', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const viaRules = rules.update(params(), 'b', { x: 30, rotation: 90 });
    useDesignerStore.getState().updateCutout('b', { x: 30, rotation: 90 });
    expect(viaRules.cutouts).toEqual(params().cutouts);

    const added = rules.add(params(), { shape: 'circle', x: 40, y: 2, width: 8, depth: 8 }, 'n');
    useDesignerStore.getState().addCutout(createDefaultCutout('n', 'circle', 40, 2, 8, 8));
    expect(added.cutouts).toEqual(params().cutouts);
  });

  it('refuses a caption that a longer label recentres past the floor corner', () => {
    const caption = { ...createDefaultCutout('cap', 'text', 1, 1, 10, 6), label: 'A' };
    useDesignerStore.getState().setParams({ cutouts: [caption] });
    const prepared = prepareCutoutChanges(
      params(),
      { summary: 'Relabel', set: [{ path: 'cap.label', value: 'ABCDEFGHIJKLMNOP' }] },
      cutoutRules(DESIGN_RULES)
    );
    expect(prepared).toMatchObject({
      kind: 'refused',
      data: { path: 'cap.label', reason: expect.stringContaining('off the floor') },
    });
  });

  it('keeps the limits of the tool to the editor, and its name to the contract', () => {
    expect(CUTOUT_CHANGE_LIMITS.SIZE_MIN_MM).toBe(MIN_CUTOUT_SIZE);
    expect(CUTOUT_CHANGE_LIMITS.LABEL).toBe(TEXT_MAX_LENGTH);
    expect(NAMED_IN_ADAPTER).toBe(PROPOSE_CUTOUT_CHANGES);
  });
});
