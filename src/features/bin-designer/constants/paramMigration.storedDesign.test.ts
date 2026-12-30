import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DesignId, OverhangConfig } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import {
  clearDesigns,
  loadDesign,
  saveDesign,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import { DESIGNS_STORE, getDb } from '@/features/bin-designer/storage/designerDb';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/features/bin-designer/types/text';
import { exportDesignJSON, parseDesignJSON } from '@/features/bin-designer/utils/designJson';
import { PADDING_MAX } from '@/shared/utils/computeAnchoredPaddings';
import { expectOk, resetAllStores } from '@/test/testUtils';

type Json = Record<string, unknown>;

const { params } = JSON.parse(
  readFileSync(join(process.cwd(), 'docs/schemas/examples/bin-design-full.json'), 'utf8')
) as { params: Record<string, Json> };

const open = (stored: Json) => migrateParams(stored);
const withOffset = (offset: unknown): Json => ({
  textDefaults: { ...DEFAULT_TEXT_STYLE_DEFAULTS, offset },
});

describe('a stored design', () => {
  it.each(['x', 'y'] as const)('gets the default for an absent textDefaults.offset.%s', (axis) => {
    const other = axis === 'x' ? 'y' : 'x';
    const { offset } = open(withOffset({ [other]: 2 })).textDefaults;
    expect(offset).toEqual({ ...DEFAULT_TEXT_STYLE_DEFAULTS.offset, [other]: 2 });
  });

  it.each(['abc', null, [1, 2], 5])(
    'gets the default for a textDefaults.offset of %j',
    (offset) => {
      expect(open(withOffset(offset)).textDefaults.offset).toEqual(
        DEFAULT_TEXT_STYLE_DEFAULTS.offset
      );
    }
  );

  it('keeps each null that the schema permits', () => {
    const side = { enabled: true, width: null, height: null, cornerRadius: null };
    const nulls = { widthMm: null, depthMm: null, cornerRadiusTop: null, cornerRadiusBottom: null };
    const cutout = { ...(params.walls.front as Json), ...nulls };
    const loaded = open({
      ...params,
      handles: { ...params.handles, front: side },
      walls: { ...params.walls, front: cutout },
      lid: { ...params.lid, grip: { mode: 'none', heightMm: null } },
    });
    expect(loaded.handles.front).toEqual(side);
    expect(loaded.walls.front).toEqual(cutout);
    expect(loaded.lid.grip.heightMm).toBeNull();
  });

  it('keeps the settings that this version does not know, at each depth', () => {
    const next = { mode: null, size: 'auto' };
    const loaded = open({
      ...params,
      next,
      empty: null,
      base: { ...params.base, next: null },
      overhang: { ...params.overhang, next },
    });
    expect(loaded).toMatchObject({ next, empty: null, base: { next: null }, overhang: { next } });
  });

  it('keeps a label text offset with a null axis, which reads as 0', () => {
    const textStyle = { offset: { x: 3, y: null } };
    expect(open({ label: { ...params.label, textStyle } }).label.textStyle).toEqual(textStyle);
  });
});

describe('a design with an overhang from the baseplate padding', () => {
  const NONE = { left: 0, right: 0, front: 0, back: 0 };
  const paramsWith = (overhang: OverhangConfig): BinParams => ({ ...DEFAULT_BIN_PARAMS, overhang });
  const store = async (overhang: OverhangConfig): Promise<DesignId> =>
    expectOk(
      await saveDesign({
        name: 'Edge bin',
        params: paramsWith(overhang),
        thumbnail: null,
        exportFileNameConfig: null,
      })
    ).id;
  const loadedOverhang = async (id: DesignId): Promise<OverhangConfig | undefined> =>
    expectOk(await loadDesign(id)).params?.overhang;

  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    await clearDesigns();
  });

  it('keeps a side of 60 mm at each load', async () => {
    const id = await store({ ...NONE, left: 60 });
    expect(await loadedOverhang(id)).toEqual({ ...NONE, left: 60 });

    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(id)));
    expect(useDesignerStore.getState().params.overhang?.left).toBe(60);
  });

  it('keeps a side of 60 mm when an edit of the height is stored', async () => {
    const id = await store({ ...NONE, left: 60 });
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(id)));
    useDesignerStore.getState().setParam('height', 5);
    expectOk(await updateDesignParams(id, useDesignerStore.getState().params));

    const row = (await (await getDb()).get(DESIGNS_STORE, id)) as SavedDesign;
    expect(row.params).toMatchObject({ height: 5, overhang: { left: 60 } });
  });

  it('lowers a side to the largest padding, plus the flare of its taper', async () => {
    const taper = { profile: 'chamfer', bandHeight: 8, ...NONE, right: 10 } as const;
    const id = await store({ ...NONE, left: 150, right: PADDING_MAX + 10, taper });
    expect(await loadedOverhang(id)).toMatchObject({ left: PADDING_MAX, right: PADDING_MAX + 10 });
  });

  it('is lowered to the limit of the designer when it is imported', () => {
    const file = exportDesignJSON('Edge bin', paramsWith({ ...NONE, left: 60 }));
    const { design } = parseDesignJSON(file, (key) => key);
    expect(design?.params.overhang?.left).toBe(DESIGNER_CONSTRAINTS.MAX_OVERHANG);
  });
});
