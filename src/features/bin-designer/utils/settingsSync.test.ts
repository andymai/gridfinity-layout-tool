import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import type { TFunction } from '@/i18n';
import { BIN_PARAMS_KEYS } from '@/shared/schema/binDesignKeys';
import { BIN_SCHEMA_KEYS } from '@/shared/schema/binSchemaKeys';
import { regridCompartments } from '@/shared/utils/compartmentRemap';
import { resolveConstraints } from '@/shared/constraints';
import { settingsSync, LAYOUT_OWNED_KEYS, SYNC_SETTINGS } from './settingsSync';
import type { SyncSettingId } from './settingsSync';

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
const sync = (source: BinParams, target: BinParams, ids: readonly SyncSettingId[]) =>
  settingsSync(source, CTX).apply(target, ids);
const reasons = (result: ReturnType<typeof sync>): Record<string, string> =>
  Object.fromEntries(result.skipped.map((skip) => [skip.setting, skip.reason]));

describe('the setting list', () => {
  it('covers every bin setting that the layout does not own, once', () => {
    const covered = SYNC_SETTINGS.flatMap((setting) => setting.keys);
    const every = [
      ...BIN_PARAMS_KEYS.filter((key) => key !== 'base'),
      ...BIN_SCHEMA_KEYS.BaseConfig.map((key) => `base.${key}`),
    ];
    const shared = ['label', 'lid', 'compartments', 'base.style'];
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
    ];
    for (const source of designs) {
      const synced = settingsSync(source, CTX);
      for (const target of designs) {
        for (const id of ALL) {
          const result = synced.apply(target, [id]);
          for (const other of SYNC_SETTINGS) {
            if (other.id === id) continue;
            expect(other.read(result.params), `${id} moved ${other.id}`).toEqual(
              other.read(target)
            );
          }
        }
      }
    }
  });
});
