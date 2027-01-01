import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { DEFAULT_TRAY_BOTTOM, footWallMm } from '@/features/bin-designer/types/base';
import type { TFunction } from '@/i18n';
import { BIN_PARAMS_KEYS } from '@/shared/schema/binDesignKeys';
import { BIN_SCHEMA_KEYS } from '@/shared/schema/binSchemaKeys';
import { regridCompartments } from '@/shared/utils/compartmentRemap';
import { resolveConstraints } from '@/shared/constraints';
import { settingsSync, LAYOUT_OWNED_KEYS, SYNC_SETTINGS } from './settingsSync';
import type { SyncResult, SyncSettingId } from './settingsSync';
import { SYNC_SETTING_LIST } from './settingsSyncList';
import type { SyncSettingDef } from './settingsSyncParts';

const t: TFunction = (key, vars) => (vars ? `${key} ${JSON.stringify(vars)}` : key);
const CTX = { t, nozzleSizeMm: 0.4 };
const ALL = SYNC_SETTINGS.map((setting) => setting.id);

const bin = (over: Partial<BinParams> = {}): BinParams =>
  migrateParams({ ...DEFAULT_BIN_PARAMS, ...over });
const base = (over: Partial<BinParams['base']>): BinParams['base'] => ({
  ...DEFAULT_BIN_PARAMS.base,
  ...over,
});
const grid = (cols: number, rows: number, texts?: string[]): BinParams['compartments'] => ({
  ...regridCompartments(DEFAULT_BIN_PARAMS.compartments, cols, rows).compartments,
  ...(texts ? { compartmentTexts: texts } : {}),
});
const pocket = (over: Partial<Cutout> = {}): Cutout => ({
  id: 'pocket',
  shape: 'rectangle',
  x: 5,
  y: 5,
  width: 20,
  depth: 20,
  cutDepth: 8,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...over,
});
const nesting = (attachment: 'magnetic' | 'friction', diameter: number): BinParams => {
  const retentionMagnet = { ...DEFAULT_BIN_PARAMS.lid.retentionMagnet, diameter };
  return bin({
    lid: { ...DEFAULT_BIN_PARAMS.lid, retentionMagnet },
    base: base({
      style: 'lid',
      trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true, attachment, retentionMagnet },
    }),
  });
};
const sync = (source: BinParams, target: BinParams, ids: readonly SyncSettingId[]) =>
  settingsSync(source, CTX).apply(target, ids);
const reasons = (result: ReturnType<typeof sync>): Record<string, string> =>
  Object.fromEntries(result.skipped.map((skip) => [skip.setting, skip.reason]));

/** Where a copy left a ticked setting incomplete, or moved or stopped one that is not ticked. */
function faults(
  source: BinParams,
  target: BinParams,
  ticked: readonly SyncSettingId[],
  { params, changed }: SyncResult
): string[] {
  const stops = (def: SyncSettingDef, from: BinParams): boolean =>
    ((def.on?.(from) ?? true) && !(def.on?.(params) ?? true)) ||
    def.lostWith?.(from, params) !== undefined;
  return SYNC_SETTING_LIST.flatMap((def) => {
    if (changed.includes(def.id)) {
      const arrived = (def.holds ?? def.same)(params, source) && !stops(def, source);
      return arrived ? [] : [`${def.id} did not arrive whole`];
    }
    if (ticked.some((id) => id === def.id)) return [];
    const kept = def.same(params, target) && !stops(def, target);
    return kept ? [] : [`${ticked.join()} moved ${def.id}`];
  });
}

describe('the setting list', () => {
  it('covers every bin setting that the layout does not own, once', () => {
    const covered = SYNC_SETTINGS.flatMap((setting) => setting.keys);
    const every = [
      ...BIN_PARAMS_KEYS.filter((key) => key !== 'base'),
      ...BIN_SCHEMA_KEYS.BaseConfig.map((key) => `base.${key}`),
    ];
    const shared = ['label', 'lid', 'compartments', 'lowFront', 'base.style'];
    expect([...new Set([...covered, ...LAYOUT_OWNED_KEYS])].sort()).toEqual([...every].sort());
    const repeated = covered.filter((key, i) => covered.indexOf(key) !== i);
    expect(repeated.filter((key) => !shared.includes(key))).toEqual([]);
  });

  it('starts with the settings that differ from the defaults, and never with what fits one bin', () => {
    const source = bin({
      width: 4,
      height: 6,
      wallThickness: 1.6,
      compartments: grid(3, 1, ['A', 'B', 'C']),
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
      base: base({ halfSockets: true }),
    });
    expect(settingsSync(source, CTX).startsTicked).toEqual([
      'wallThickness',
      'scoop',
      'halfSockets',
    ]);
  });
});

describe('settingsSync', () => {
  it('copies the ticked settings and keeps every other setting of the target', () => {
    const source = bin({
      height: 6,
      wallThickness: 1.6,
      base: base({ halfSockets: true, magnetDepth: 3, stackingLip: false }),
    });
    const target = bin({
      width: 5,
      depth: 1,
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
    });
    const result = sync(source, target, ['wallThickness', 'halfSockets']);
    expect(result.skipped).toEqual([]);
    expect(result.changed).toEqual(['wallThickness', 'halfSockets']);
    expect(result.params).toEqual({
      ...target,
      wallThickness: 1.6,
      base: { ...target.base, halfSockets: true },
    });
  });

  it('reports a ticked setting that already matches as unchanged', () => {
    const result = sync(bin(), bin({ height: 7 }), ['wallThickness']);
    expect(result.changed).toEqual([]);
    expect(result.unchanged).toEqual(['wallThickness']);
  });

  it('turns a feature off when the source has it off', () => {
    const target = bin({ scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } });
    expect(sync(bin(), target, ['scoop']).params.scoop.enabled).toBe(false);
  });

  it('skips a setting that a feature of the target rules out, and copies the rest', () => {
    const source = bin({ wallThickness: 1.6, base: base({ lightweight: true }) });
    const target = bin({ scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } });
    const result = sync(source, target, ['wallThickness', 'lightweight']);
    expect(reasons(result)).toEqual({ lightweight: 'binDesigner.scoopDisablesLightweight' });
    expect(result.changed).toEqual(['wallThickness']);
    expect(result.params.base.lightweight).toBe(false);
    expect(result.params.scoop.enabled).toBe(true);
  });

  it('copies the foot wall with the underside relief, 3 mm included', () => {
    const relief = (footWallThickness?: number): BinParams =>
      bin({
        base: base({
          lightweight: true,
          lightweightMode: 'underside',
          ...(footWallThickness === undefined ? {} : { footWallThickness }),
        }),
      });
    const copied = (source: BinParams, target: BinParams): number =>
      footWallMm(sync(source, target, ['lightweight']).params.base);
    expect(copied(relief(1.2), bin())).toBe(1.2);
    expect(copied(relief(1.2), relief())).toBe(1.2);
    expect(copied(relief(), relief(1.2))).toBe(3);
    const cleared = sync(relief(), relief(1.2), ['lightweight']).params.base;
    expect(JSON.stringify(cleared)).not.toContain('footWallThickness');
    expect(copied(relief(), bin())).toBe(3);
    expect(sync(relief(3), relief(), ['lightweight']).changed).toEqual([]);
  });

  it('takes both when the ticked settings clear the conflict together', () => {
    const source = bin({ base: base({ lightweight: true }) });
    const target = bin({ scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true } });
    const result = sync(source, target, ['lightweight', 'scoop']);
    expect(result.skipped).toEqual([]);
    expect(result.params.base.lightweight).toBe(true);
    expect(result.params.scoop.enabled).toBe(false);
  });

  it('settles a pair that clears together while an unrelated setting is skipped', () => {
    const source = bin({
      base: base({ style: 'flat' }),
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
    });
    const target = bin({ base: base({ style: 'magnet' }), style: 'slotted' });
    const result = sync(source, target, ['bodyType', 'magnets', 'labelTabs']);
    expect(reasons(result)).toEqual({ labelTabs: 'binDesigner.labelTabsUnavailableSlotted' });
    expect(result.params.base.style).toBe('flat');
  });

  it('keeps the magnets of a target when a flat base would drop them', () => {
    const result = sync(
      bin({ base: base({ style: 'flat' }) }),
      bin({ base: base({ style: 'magnet' }) }),
      ['bodyType']
    );
    expect(reasons(result)).toEqual({ bodyType: 'binDesigner.flatFloorDisablesAttachment' });
    expect(result.params.base.style).toBe('magnet');
  });

  it('keeps the flat base of a target when magnets would replace it', () => {
    const result = sync(
      bin({ base: base({ style: 'magnet' }) }),
      bin({ base: base({ style: 'flat' }) }),
      ['magnets']
    );
    expect(reasons(result)).toEqual({ magnets: 'binDesigner.flatFloorDisablesAttachment' });
    expect(result.params.base.style).toBe('flat');
  });

  it('copies magnets and keeps the screws of the target', () => {
    const result = sync(
      bin({ base: base({ style: 'magnet' }) }),
      bin({ base: base({ style: 'screw' }) }),
      ['magnets']
    );
    expect(result.params.base.style).toBe('magnet_and_screw');
  });

  it('does not empty the interior of a target for a solid or spacer bin', () => {
    const target = bin({ compartments: grid(2, 2) });
    const solid = sync(bin({ style: 'solid', base: base({ solid: true }) }), target, [
      'interiorStyle',
    ]);
    expect(reasons(solid)).toEqual({ interiorStyle: 'binDesigner.solidDisablesCavity' });
    const spacer = sync(bin({ base: base({ spacer: true }) }), target, ['bodyType']);
    expect(reasons(spacer)).toEqual({ bodyType: 'binDesigner.spacerDisablesInterior' });
    expect(spacer.params.compartments).toEqual(target.compartments);
  });

  it('says when a setting changes another one that is not ticked', () => {
    const source = bin({ height: 1, base: base({ tile: true }) });
    const result = sync(source, bin({ height: 4 }), ['bodyType']);
    expect(reasons(result)).toEqual({
      bodyType:
        'binDesigner.settingsSync.changesToo {"setting":"binDesigner.variants.field.height"}',
    });
    expect(sync(source, bin({ height: 4 }), ['bodyType', 'height']).skipped).toEqual([]);
  });

  it('skips pockets on a bin that is not solid, and pockets that lie outside a smaller bin', () => {
    const source = bin({
      width: 3,
      style: 'solid',
      base: base({ solid: true }),
      cutouts: [pocket({ x: 80 })],
    });
    expect(reasons(sync(source, bin({ width: 3 }), ['cutouts']))).toEqual({
      cutouts:
        'binDesigner.settingsSync.needsToo {"setting":"binDesigner.settingsSync.interiorStyle"}',
    });
    expect(reasons(sync(source, bin({ width: 2 }), ['interiorStyle', 'cutouts']))).toEqual({
      cutouts: 'binDesigner.settingsSync.pocketsOutside',
    });
    expect(sync(source, bin({ width: 3 }), ['interiorStyle', 'cutouts']).skipped).toEqual([]);
  });

  it('carries the words of the target into a new grid, and refuses a grid that drops one', () => {
    const target = bin({ compartments: grid(3, 1, ['A', '', 'C']) });
    const wider = sync(bin({ compartments: grid(4, 1, ['X']) }), target, ['compartments']);
    expect(wider.params.compartments.cols).toBe(4);
    expect(wider.params.compartments.compartmentTexts).toEqual(['A', '', 'C']);
    const narrower = sync(bin({ compartments: grid(2, 1) }), target, ['compartments']);
    expect(reasons(narrower)).toEqual({
      compartments:
        'binDesigner.settingsSync.changesToo {"setting":"binDesigner.settingsSync.words"}',
    });
    expect(narrower.params.compartments).toEqual(target.compartments);
  });

  it('skips compartments that are too small for the target', () => {
    const result = sync(bin({ width: 6, compartments: grid(8, 1) }), bin({ width: 1 }), [
      'compartments',
    ]);
    expect(reasons(result)).toEqual({
      compartments: 'binDesigner.settingsSync.compartmentsTooSmall',
    });
  });

  it('does not report a problem that the target had before', () => {
    const target = bin({
      base: base({ lightweight: true }),
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
    });
    expect(sync(bin({ wallThickness: 1.6 }), target, ['wallThickness']).skipped).toEqual([]);
  });

  it('puts reordered labels in their places', () => {
    const source = bin({ compartments: grid(2, 1, ['Screws', 'Nuts']) });
    const target = bin({ compartments: grid(2, 1, ['Nuts', 'Screws']) });
    const result = sync(source, target, ['words']);
    expect(result.changed).toEqual(['words']);
    expect(result.params.compartments.compartmentTexts).toEqual(['Screws', 'Nuts']);
    const rows = (texts: string[]): BinParams =>
      bin({ label: { ...DEFAULT_BIN_PARAMS.label, rowTexts: texts } });
    expect(sync(rows(['A', 'B']), rows(['B', 'A']), ['words']).params.label.rowTexts).toEqual([
      'A',
      'B',
    ]);
  });

  it('reports labels as copied once, also onto another grid', () => {
    const source = bin({ compartments: grid(1, 2, ['C', 'D']) });
    const once = sync(source, bin({ compartments: grid(2, 2) }), ['words']);
    expect(once.params.compartments.compartmentTexts).toEqual(['C', '', 'D']);
    expect(sync(source, once.params, ['words']).unchanged).toEqual(['words']);
  });

  it('takes the text of a wide front plate for words, apart from the front itself', () => {
    const front = (text?: string): BinParams =>
      bin({
        height: 6,
        lowFront: {
          side: 'front',
          heightMm: text === undefined ? 20 : 14,
          angleDeg: 45,
          label: { plates: 'wide', ...(text === undefined ? {} : { text }) },
        },
      });
    const label = (result: ReturnType<typeof sync>): unknown => result.params.lowFront?.label;

    const words = sync(front('Screws'), front(), ['words']);
    expect(words.changed).toEqual(['words']);
    expect(label(words)).toEqual({ plates: 'wide', text: 'Screws' });
    expect(words.params.lowFront?.heightMm).toBe(20);

    const shape = sync(front(), front('Nuts'), ['lowFront']);
    expect(shape.changed).toEqual(['lowFront']);
    expect(shape.params.lowFront).toEqual({
      ...front().lowFront,
      label: { plates: 'wide', text: 'Nuts' },
    });
    expect(label(sync(front('Screws'), front(), ['lowFront']))).toEqual({ plates: 'wide' });
  });

  it('needs a front label for its text, and moves both when both are ticked', () => {
    const source = bin({
      height: 6,
      lowFront: {
        side: 'front',
        heightMm: 14,
        angleDeg: 45,
        label: { plates: 'wide', text: 'Screws' },
      },
    });
    const plain = bin({ height: 6 });
    expect(reasons(sync(source, plain, ['words']))).toEqual({
      words: 'binDesigner.settingsSync.needsToo {"setting":"binDesigner.lowFront.title"}',
    });
    expect(sync(source, plain, ['lowFront', 'words']).params.lowFront).toEqual(source.lowFront);
    expect(reasons(sync(plain, source, ['lowFront']))).toEqual({
      lowFront: 'binDesigner.settingsSync.changesToo {"setting":"binDesigner.settingsSync.words"}',
    });
    expect(sync(plain, source, ['lowFront', 'words']).params.lowFront).toBeUndefined();
  });

  it('copies a plate left blank, which holds nothing to lose with its front', () => {
    const low = (label?: { plates: 'wide'; text?: string }): BinParams =>
      bin({ height: 6, lowFront: { side: 'front', heightMm: 14, angleDeg: 45, label } });
    const blank = low({ plates: 'wide', text: '' });
    const off = bin({ height: 6 });
    expect(sync(off, blank, ['lowFront'])).toMatchObject({ changed: ['lowFront'], skipped: [] });
    expect(sync(blank, off, ['words']).skipped).toEqual([]);
    const words = sync(blank, low({ plates: 'wide' }), ['words']);
    expect(words.changed).toEqual(['words']);
    expect(words.params.lowFront?.label).toEqual({ plates: 'wide', text: '' });
  });

  it('moves a grid and its labels together when a third setting is refused', () => {
    const source = bin({
      compartments: grid(1, 2, ['C', 'D']),
      base: base({ lightweight: true }),
    });
    const target = bin({
      compartments: grid(2, 1, ['A', 'B']),
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
    });
    const result = sync(source, target, ['compartments', 'words', 'lightweight']);
    expect(reasons(result)).toEqual({ lightweight: 'binDesigner.scoopDisablesLightweight' });
    expect(result.params.compartments).toEqual(source.compartments);
  });

  it('moves a height and a base-only body together when the grid is refused', () => {
    const source = bin({ width: 6, height: 4, compartments: grid(8, 1) });
    const target = bin({ width: 1, height: 1, base: base({ tile: true }) });
    const result = sync(source, target, ['height', 'bodyType', 'compartments']);
    expect(reasons(result)).toEqual({
      compartments: 'binDesigner.settingsSync.compartmentsTooSmall',
    });
    expect(result.changed).toEqual(['height', 'bodyType']);
    expect(result.params.height).toBe(4);
    expect(result.params.base.tile).toBeUndefined();
  });

  it('copies magnets onto a nesting bin and between nesting bins', () => {
    const source = bin({ base: base({ style: 'magnet', magnetDiameter: 8, magnetDepth: 3 }) });
    const friction = nesting('friction', 6);
    const onto = sync(source, friction, ['magnets']);
    expect(onto.skipped).toEqual([]);
    expect(onto.params.base.style).toBe('lid');
    expect(onto.params.base.trayBottom).toMatchObject({
      floorAtBed: true,
      attachment: 'magnetic',
      retentionMagnet: { diameter: 8, depth: 3 },
    });
    expect(onto.params.lid.retentionMagnet).toMatchObject({ diameter: 8, depth: 3 });

    const between = sync(nesting('magnetic', 10), nesting('magnetic', 6), ['magnets']);
    expect(between.changed).toEqual(['magnets']);
    expect(between.params.lid.retentionMagnet.diameter).toBe(10);
  });

  it('refuses a nesting magnet that is too big for a socket', () => {
    const result = sync(nesting('magnetic', 14), bin({ base: base({ style: 'magnet' }) }), [
      'magnets',
    ]);
    expect(reasons(result)).toEqual({ magnets: 'binDesigner.settingsSync.outOfRange' });
    expect(result.params.base.magnetDiameter).toBe(DEFAULT_BIN_PARAMS.base.magnetDiameter);
  });

  it('keeps the magnets of a bin that turns into a nesting bin, and back', () => {
    const magnetic = bin({ base: base({ style: 'magnet', magnetDiameter: 8, magnetDepth: 3 }) });
    const nested = sync(nesting('friction', 6), magnetic, ['bodyType']);
    expect(nested.skipped).toEqual([]);
    expect(nested.params.base.trayBottom?.attachment).toBe('magnetic');
    expect(nested.params.lid.retentionMagnet).toMatchObject({ diameter: 8, depth: 3 });
    const back = sync(bin(), nested.params, ['bodyType']);
    expect(back.params.base).toMatchObject({ style: 'magnet', magnetDiameter: 8, magnetDepth: 3 });
  });

  it('refuses a repeated pocket whose copies lie outside a smaller bin', () => {
    const array = {
      mode: 'grid',
      cols: 3,
      rows: 1,
      pitchX: 40,
      pitchY: 40,
      count: 3,
      radius: 10,
      startAngle: 0,
      rotateToCenter: false,
    } as const;
    const solid = { style: 'solid', base: base({ solid: true }) } as const;
    const source = bin({ ...solid, width: 3, cutouts: [pocket({ width: 10, depth: 10, array })] });
    expect(reasons(sync(source, bin({ ...solid, width: 1 }), ['cutouts']))).toEqual({
      cutouts: 'binDesigner.settingsSync.pocketsOutside',
    });
    expect(sync(source, bin({ ...solid, width: 3 }), ['cutouts']).skipped).toEqual([]);
  });

  it('refuses lid holes and raised shapes that lie outside a smaller bin', () => {
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: false };
    const holes = { lid: { ...lid, cutouts: [pocket({ x: 80, width: 10, depth: 10 })] } };
    const pegs = { raisedShapes: [pocket({ x: 80, width: 10, depth: 10 })] };
    const outside = { cutouts: 'binDesigner.settingsSync.pocketsOutside' };
    expect(reasons(sync(bin({ ...holes, width: 3 }), bin({ lid, width: 1 }), ['cutouts']))).toEqual(
      outside
    );
    expect(reasons(sync(bin({ ...pegs, width: 3 }), bin({ width: 1 }), ['cutouts']))).toEqual(
      outside
    );
    expect(sync(bin({ ...holes, width: 3 }), bin({ lid, width: 3 }), ['cutouts']).skipped).toEqual(
      []
    );
  });

  it('copies a pocket that runs out through a wall in the source too', () => {
    const solid = { style: 'solid', base: base({ solid: true }) } as const;
    const source = bin({ ...solid, cutouts: [pocket({ x: -10 })] });
    expect(sync(source, bin(solid), ['cutouts']).changed).toEqual(['cutouts']);
  });

  it('refuses a pocket that leaves the bin, also when another one was outside before', () => {
    const solid = { style: 'solid', base: base({ solid: true }) } as const;
    const swap = [
      pocket({ id: 'a', x: 35, y: 5, width: 10, depth: 10 }),
      pocket({ id: 'b', x: 5, y: 80, width: 10, depth: 10 }),
    ];
    const outside = { cutouts: 'binDesigner.settingsSync.pocketsOutside' };
    const source = bin({ ...solid, width: 1, depth: 3, cutouts: swap });
    expect(reasons(sync(source, bin({ ...solid, width: 3, depth: 1 }), ['cutouts']))).toEqual(
      outside
    );
    const wall = [pocket({ x: 5, y: 118, width: 10, depth: 10 })];
    const deep = bin({ ...solid, depth: 3, cutouts: wall });
    expect(sync(deep, bin({ ...solid, depth: 3 }), ['cutouts']).skipped).toEqual([]);
    expect(reasons(sync(deep, bin({ ...solid, depth: 1 }), ['cutouts']))).toEqual(outside);
  });

  it('refuses an interior that would stop the pockets of the target', () => {
    const solid = bin({ style: 'solid', base: base({ solid: true }), cutouts: [pocket()] });
    const result = sync(bin(), solid, ['interiorStyle']);
    expect(result.changed).toEqual([]);
    expect(reasons(result)).toEqual({
      interiorStyle:
        'binDesigner.settingsSync.changesToo {"setting":"binDesigner.cutoutEditor.boardCutouts"}',
    });
    expect(sync(bin(), solid, ['interiorStyle', 'cutouts']).skipped).toEqual([]);
    const shaped = bin({ raisedShapes: [pocket({ shape: 'circle', width: 8, depth: 8 })] });
    expect(sync(solid, shaped, ['interiorStyle']).changed).toEqual([]);
  });

  it('asks for the lid when pockets and lid holes come together', () => {
    const solid = { style: 'solid', base: base({ solid: true }) } as const;
    const lid = { ...DEFAULT_BIN_PARAMS.lid, stackableTop: false };
    const holes = { ...lid, enabled: true, cutouts: [pocket()] };
    const source = bin({ ...solid, cutouts: [pocket()], lid: holes });
    const target = bin({ ...solid, lid });
    expect(reasons(sync(source, target, ['cutouts']))).toEqual({
      cutouts: 'binDesigner.settingsSync.needsToo {"setting":"binDesigner.lid.enable"}',
    });
    expect(sync(source, target, ['cutouts', 'lid']).skipped).toEqual([]);
  });

  it('refuses magnets that would reach an unticked lid through a new body', () => {
    const target = bin({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    const result = sync(nesting('magnetic', 9), target, ['bodyType', 'magnets']);
    expect(result.params.lid.retentionMagnet).toEqual(target.lid.retentionMagnet);
    expect(reasons(result)).toEqual({
      magnets: 'binDesigner.settingsSync.changesToo {"setting":"binDesigner.lid.enable"}',
    });
  });

  it('copies a lid that stops matching when the body changes', () => {
    const withLid = (params: BinParams, diameter: number): BinParams => ({
      ...params,
      lid: {
        ...params.lid,
        enabled: true,
        retentionMagnet: { ...params.lid.retentionMagnet, diameter },
      },
    });
    const source = withLid(bin(), 10);
    const result = sync(source, withLid(nesting('friction', 6), 6), ['lid', 'bodyType']);
    expect(result.skipped).toEqual([]);
    expect(result.params.lid.retentionMagnet.diameter).toBe(10);
  });

  it('refuses a lid that would drop the holes of the lid it replaces', () => {
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    const target = bin({ lid: { ...lid, stackableTop: false, cutouts: [pocket()] } });
    const source = bin({ lid: { ...lid, stackableTop: true, stackLipOnly: false } });
    const result = sync(source, target, ['lid']);
    expect(reasons(result)).toEqual({ lid: 'binDesigner.lid.editCutoutsBlocked' });
    expect(result.params.lid).toEqual(target.lid);
  });

  it('asks for the lid when the source has holes in its lid only', () => {
    const source = bin({
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        enabled: true,
        stackableTop: false,
        cutouts: [pocket()],
      },
    });
    expect(reasons(sync(source, bin(), ['cutouts']))).toEqual({
      cutouts: 'binDesigner.settingsSync.needsToo {"setting":"binDesigner.lid.enable"}',
    });
    expect(sync(source, bin(), ['cutouts', 'lid']).skipped).toEqual([]);
  });

  it('asks for the interior when only the holes in the lid would build', () => {
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true, stackableTop: false };
    const source = bin({
      style: 'solid',
      base: base({ solid: true }),
      cutouts: [pocket()],
      lid: { ...lid, cutouts: [pocket()] },
    });
    expect(reasons(sync(source, bin({ lid }), ['cutouts']))).toEqual({
      cutouts:
        'binDesigner.settingsSync.needsToo {"setting":"binDesigner.settingsSync.interiorStyle"}',
    });
    expect(sync(source, bin({ lid }), ['cutouts', 'interiorStyle']).skipped).toEqual([]);
  });

  it('refuses raised shapes, and keeps them, where the bin has no floor for them', () => {
    const shaped = bin({ raisedShapes: [pocket({ shape: 'circle', width: 8, depth: 8 })] });
    const block = bin({ base: base({ tile: true }), height: 1 });
    expect(reasons(sync(shaped, block, ['cutouts']))).toEqual({
      cutouts: 'binDesigner.raisedShapes.noFloor',
    });
    const result = sync(nesting('friction', 6), shaped, ['bodyType']);
    expect(reasons(result)).toEqual({ bodyType: 'binDesigner.raisedShapes.noFloor' });
    expect(sync(shaped, bin(), ['cutouts']).params.raisedShapes).toEqual(shaped.raisedShapes);
  });

  it('copies the magnets of a lid from a nesting bin, and not onto one', () => {
    const lidded = (params: BinParams): BinParams => ({
      ...params,
      lid: { ...params.lid, enabled: true },
    });
    const source = lidded(nesting('friction', 10));
    const onto = sync(source, lidded(bin()), ['lid']);
    expect(onto.changed).toEqual(['lid']);
    expect(onto.params.lid.retentionMagnet.diameter).toBe(10);
    const kept = sync(source, lidded(nesting('friction', 6)), ['lid']);
    expect(kept.unchanged).toEqual(['lid']);
    expect(kept.params.lid.retentionMagnet.diameter).toBe(6);
  });

  it('refuses a nesting body that would change the magnets of the lid', () => {
    const target = bin({
      base: base({ style: 'magnet', magnetDiameter: 6, magnetDepth: 2 }),
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        enabled: true,
        retentionMagnet: { ...DEFAULT_BIN_PARAMS.lid.retentionMagnet, diameter: 10 },
      },
    });
    const result = sync(nesting('friction', 6), target, ['bodyType']);
    expect(result.changed).toEqual([]);
    expect(result.params.lid).toEqual(target.lid);
  });

  it('copies a fill that is measured from the floor at the same height', () => {
    const filled = (height: number, topOffset: number): BinParams =>
      bin({
        height,
        style: 'solid',
        base: base({ solid: true }),
        cutouts: [pocket({ cutDepth: 5 })],
        cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, fillReference: 'floor', topOffset },
      });
    const source = filled(4, 4);
    const same = sync(source, filled(4, 8), ['cutouts']);
    expect(same.changed).toEqual(['cutouts']);
    expect(same.params.cutoutConfig.topOffset).toBe(4);
    const taller = sync(source, filled(6, 2), ['cutouts']);
    expect(taller.params.cutoutConfig.topOffset).toBeCloseTo(18, 5);
    expect(sync(source, taller.params, ['cutouts']).unchanged).toEqual(['cutouts']);
  });

  it('leaves the grid units and the low-profile foot to the layout', () => {
    const source = bin({ gridUnitMm: 50, heightUnitMm: 10, base: base({ lowProfile: true }) });
    const { params } = sync(source, bin(), ALL);
    expect(params.gridUnitMm).toBe(42);
    expect(params.heightUnitMm).toBe(7);
    expect(params.base.lowProfile).toBeUndefined();
  });

  it('reproduces the source when every setting is ticked', () => {
    const source = resolveConstraints(
      bin({
        width: 3,
        depth: 2.5,
        height: 5,
        wallThickness: 1.6,
        compartments: grid(3, 2, ['A', 'B']),
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
        wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true },
        base: base({ style: 'magnet', magnetDepth: 3, cornerHolesOnly: true }),
      }),
      { feature: 'base.halfSockets', enabled: true }
    ).params;
    const target = bin({
      base: base({ style: 'flat', rimFillet: true, stackingLip: false }),
      extraWallHeightMm: 4,
    });
    const result = sync(source, target, ALL);
    expect(result.skipped).toEqual([]);
    expect(result.params).toEqual(source);
  });

  it('never changes a setting that is not ticked, over every single setting and pair of designs', () => {
    const designs: readonly BinParams[] = [
      bin(),
      bin({ height: 1, base: base({ tile: true }) }),
      bin({ height: 2, base: base({ spacer: true }) }),
      bin({ base: base({ style: 'flat' }) }),
      bin({ base: base({ style: 'magnet_and_screw', halfSockets: true }) }),
      bin({ base: base({ feet: 'detachable' }) }),
      bin({ style: 'solid', base: base({ solid: true }), cutouts: [pocket()] }),
      bin({ style: 'slotted' }),
      bin({
        compartments: grid(2, 2, ['A', 'B']),
        label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
      }),
      bin({ lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true }, height: 8 }),
      bin({ slant: { angleDeg: 20, side: 'back' } }),
      nesting('friction', 6),
      nesting('magnetic', 9),
      bin({ raisedShapes: [pocket({ shape: 'circle', width: 8, depth: 8 })] }),
      bin({
        lid: {
          ...DEFAULT_BIN_PARAMS.lid,
          enabled: true,
          retentionMagnet: { ...DEFAULT_BIN_PARAMS.lid.retentionMagnet, diameter: 10 },
        },
      }),
      bin({
        lid: {
          ...DEFAULT_BIN_PARAMS.lid,
          enabled: true,
          stackableTop: false,
          cutouts: [pocket()],
        },
      }),
      bin({
        height: 5,
        style: 'solid',
        base: base({ solid: true }),
        cutouts: [pocket({ cutDepth: 4 })],
        cutoutConfig: { ...DEFAULT_BIN_PARAMS.cutoutConfig, fillReference: 'floor', topOffset: 9 },
      }),
    ];
    const found: string[] = [];
    for (const source of designs) {
      const synced = settingsSync(source, CTX);
      for (const target of designs) {
        const all = synced.apply(target, ALL);
        const reported = [...all.changed, ...all.unchanged, ...all.skipped.map((s) => s.setting)];
        expect(reported.sort()).toEqual([...ALL].sort());
        for (const id of ALL)
          found.push(...faults(source, target, [id], synced.apply(target, [id])));
      }
    }

    let seed = 7;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const pick = (): BinParams => designs[Math.floor(random() * designs.length)];
    for (let run = 0; run < 1500; run++) {
      const [source, target, share] = [pick(), pick(), random()];
      const ticked = ALL.filter(() => random() < share);
      const synced = settingsSync(source, CTX);
      const result = synced.apply(target, ticked);
      found.push(...faults(source, target, ticked, result));
      if (result.skipped.length > 0) continue;
      const again = synced.apply(result.params, ticked).changed;
      if (again.length > 0) found.push(`a second copy moved ${again.join()}`);
    }
    expect(found).toEqual([]);
  });
});
