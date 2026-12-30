import { describe, expect, it } from 'vitest';
import designSchema from '../../../../public/schema/bin-design.schema.json';
import { createDefaultCutout } from '../components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { migrateParams } from '../constants/paramMigration';
import { useDesignerStore } from '../store/designer';
import type { BinParams, Cutout, PathPoint } from '../types';
import { toStorable } from './storableParams';

type Json = Record<string, unknown>;
type Store = ReturnType<typeof useDesignerStore.getState>;
const DEFS = designSchema.$defs as unknown as Record<string, Json>;
const SIDES = ['front', 'back', 'left', 'right'] as const;
const SHAPES = [
  'rectangle',
  'circle',
  'path',
  'polygon',
  'slot',
  'trapezoid',
  'knifeSlot',
  'text',
] as const;

/** Heights and distances that a control ties to the bin, with the largest bin and units. */
const PAST_THE_SCHEMA: Record<string, readonly number[]> = {
  'BinParams.width': [0.5, 7.5, 20],
  'BinParams.depth': [0.5, 7.5, 20],
  'BinParams.height': [0.04, 2, 4.37, 50],
  'BinParams.gridUnitMm': [1, 42, 200],
  'BinParams.gridUnitMmY': [1, 42, 200],
  'BinParams.heightUnitMm': [1, 7, 50],
  'AxisSlotConfig.pitch': [10, 50],
  'LabelTabConfig.height': [0.4, 2600],
  'WallTaperConfig.bandHeight': [0, 2600],
  'AccentBandConfig.heightMm': [0, 2600],
  'TextOffset.x': [-10000, 0, 10000],
  'TextOffset.y': [-10000, 0, 10000],
};

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function makeActions(next: () => number) {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  const upTo = (count: number): number => Math.floor(next() * (count + 1));

  /** A number at its limits, between them, below the lower one, or one of the choices. */
  function value(schema: Json, name: string): unknown {
    if (name in PAST_THE_SCHEMA) return pick(PAST_THE_SCHEMA[name]);
    if (typeof schema.$ref === 'string') return object(schema.$ref.split('/').at(-1) ?? '');
    if (Array.isArray(schema.enum)) return pick(schema.enum as unknown[]);
    if ('const' in schema) return schema.const;
    if (Array.isArray(schema.oneOf)) return value(pick(schema.oneOf as Json[]), name);
    if (Array.isArray(schema.type)) return value({ ...schema, type: pick(schema.type) }, name);
    if (schema.type === 'null') return null;
    if (schema.type === 'boolean') return next() < 0.5;
    if (schema.type === 'string')
      return schema.pattern ? pick(['#a1B2c3', '#222']) : pick(['', 'é']);
    if (schema.type === 'array') {
      return Array.from({ length: upTo(2) }, () => value(schema.items as Json, name));
    }
    const low = Number(schema.minimum ?? schema.exclusiveMinimum ?? -500);
    const high = Number(schema.maximum ?? 5000);
    const near = [low, high, (low + high) / 2, low / 2, Math.min(low, 0)];
    const chosen = pick(near);
    return schema.type === 'integer' ? Math.round(chosen) : chosen;
  }

  /** A part with a new value for some of its settings, or for each one. */
  function some(def: string, without: readonly string[] = [], share = 0.3): Json {
    const properties = DEFS[def].properties as Record<string, Json>;
    const keys = Object.keys(properties).filter((key) => !without.includes(key) && next() < share);
    return Object.fromEntries(keys.map((key) => [key, value(properties[key], `${def}.${key}`)]));
  }
  const object = (def: string): Json => some(def, [], 1);

  const grid = () => {
    const cols = 1 + upTo(7);
    const rows = 1 + upTo(7);
    return { cols, rows, cells: Array.from({ length: cols * rows }, () => upTo(3)) };
  };
  const length = (): number => pick([0, 1e-6, 0.1, 12.5, 40, 5000]);
  let made = 0;
  const cutout = (): Cutout => {
    const [x, y, width, depth] = [length(), length(), length(), length()];
    const path: PathPoint[] = [0, 0.5, 1].map((part) => ({
      x: x + part * width,
      y: y + part * depth,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    }));
    const shape = pick(SHAPES);
    const one = createDefaultCutout(`c${++made}`, shape, x, y, width, depth);
    return { ...one, cutDepth: length(), ...(shape === 'path' ? { path } : {}) };
  };
  const ids = (s: Store): string[] =>
    [...s.params.cutouts, ...(s.params.lid.cutouts ?? []), ...(s.params.raisedShapes ?? [])]
      .map((c) => c.id)
      .filter(() => next() < 0.5);
  const tag = (s: Store): string => pick(s.params.cutouts.map((c) => c.groupId ?? c.id)) ?? '';
  const cell = (s: Store): number => pick(s.params.compartments.cells);
  const rect = (s: Store) => {
    const { cols, rows } = s.params.compartments;
    const [col, row] = [upTo(cols - 1), upTo(rows - 1)];
    return { col, row, w: 1 + upTo(cols - 1 - col), h: 1 + upTo(rows - 1 - row) };
  };
  const text = (): string => pick(['', 'M3', 'Zangenschlüssel 🔧', 'x'.repeat(300)]);

  const settings = Object.keys(DEFS.BinParams.properties as Json).filter(
    (key) =>
      !/^(cutout|compartments|cellMask|slotConfig|lid|meshAssets|raised|labelList|surface)/.test(
        key
      )
  );
  const actions: Record<string, (s: Store) => unknown> = {
    setParam: (s) => {
      const key = pick(settings) as keyof BinParams;
      const def = (DEFS.BinParams.properties as Record<string, Json>)[key];
      s.setParam(key, value(def, `BinParams.${key}`) as BinParams[typeof key]);
    },
    setParams: (s) =>
      s.setParams(
        pick([
          { height: 50, heightUnitMm: 50 },
          { width: 0.5, gridUnitMm: 1 },
        ])
      ),
    updateBase: (s) => s.updateBase(some('BaseConfig')),
    updateLabel: (s) => s.updateLabel(some('LabelTabConfig')),
    updateScoop: (s) => s.updateScoop(some('ScoopConfig')),
    updateWalls: (s) => s.updateWalls(some('WallConfig')),
    updateWallSide: (s) => s.updateWallSide(pick(SIDES), some('WallCutout')),
    updateSlide: (s) => s.updateSlide(some('SlideConfig')),
    updateOverhang: (s) => s.updateOverhang(some('OverhangConfig')),
    updateHandles: (s) => s.updateHandles(some('HandleConfig')),
    updateHandleSide: (s) => s.updateHandleSide(pick(SIDES), some('HandleSide')),
    updateLid: (s) => s.updateLid(some('LidConfig', ['cutouts'])),
    updateWallPattern: (s) => s.updateWallPattern(some('WallPatternConfig')),
    updateWallLabelSlots: (s) => s.updateWallLabelSlots(some('WallLabelSlotsConfig')),
    updateFloorPattern: (s) => s.updateFloorPattern(some('FloorPatternConfig')),
    updateCutoutConfig: (s) => s.updateCutoutConfig(some('CutoutConfig')),
    setTextDefaults: (s) => s.setTextDefaults(some('TextStyleDefaults')),
    setLabelTabTextStyle: (s) => s.setLabelTabTextStyle(some('TextStyleOverride')),
    featureColors: (s) =>
      s.setParam(
        'featureColors',
        object('FeatureColorConfig') as unknown as BinParams['featureColors']
      ),
    slotConfig: (s) => {
      const slots = object('SlotConfig') as unknown as BinParams['slotConfig'];
      s.setParam('slotConfig', { ...slots, customGrid: grid() });
    },
    setCompartmentGrid: (s) => s.setCompartmentGrid(1 + upTo(11), 1 + upTo(11)),
    mergeCells: (s) => s.mergeCells([0, s.params.compartments.cells.length - 1]),
    splitCompartment: (s) => s.splitCompartment(cell(s)),
    setCompartmentText: (s) => s.setCompartmentText(cell(s), text()),
    setCompartmentFloorRaise: (s) => s.setCompartmentFloorRaise(cell(s), pick([0, 4, 1e6])),
    setCompartmentDividerHeight: (s) => s.setCompartmentDividerHeight(pick(['auto', 1, 2600])),
    setCompartmentColor: (s) => s.setCompartmentColor(cell(s), pick(['#123456', null])),
    setCompartmentPlateWidth: (s) => s.setCompartmentPlateWidth(cell(s), pick([1, 3, null])),
    setLabelList: (s) => s.setLabelList(Array.from({ length: 120 }, () => [text(), text()])),
    setDividerOverride: (s) =>
      s.setDividerOverrides([
        { compartmentA: 0, compartmentB: 1, offsetStart: pick([-9999, 0, 9999]), offsetEnd: 0 },
      ]),
    drawBentoCompartment: (s) => s.drawBentoCompartment(rect(s)),
    stashBentoCompartment: (s) => s.stashBentoCompartment(cell(s)),
    setWallText: (s) => s.setWallText(pick(SIDES), text()),
    setFloorText: (s) => s.setFloorText(text()),
    setFloorTextFromBin: (s) => s.setFloorTextFromBin(pick([true, false])),
    clearFloorText: (s) => s.clearFloorText(),
    setLidText: (s) => s.setLidText(text()),
    setCutoutEditorOpen: (s) => s.setCutoutEditorOpen(true, pick(['bin', 'lid', 'raised'])),
    addCutout: (s) => s.addCutout(cutout()),
    updateCutout: (s) => {
      const change = some('Cutout', ['id', 'shape', 'groupId', 'parentGroups', 'array', 'path']);
      for (const id of ids(s)) s.updateCutout(id, change);
    },
    setCutoutArray: (s) => {
      const repeat = object('CutoutArrayConfig') as unknown as NonNullable<Cutout['array']>;
      for (const id of ids(s)) s.setCutoutArray(id, repeat);
    },
    duplicateCutouts: (s) => s.duplicateCutouts(ids(s)),
    groupCutouts: (s) => s.groupCutouts(ids(s)),
    peelGroup: (s) => s.peelGroup(tag(s)),
    setCutoutGroupName: (s) => s.setCutoutGroupName(tag(s), text().slice(0, 60)),
    removeCutout: (s) => s.removeCutoutsBatch(ids(s)),
    undo: (s) => s.undo(),
    redo: (s) => s.redo(),
    resetToDefaults: (s) => s.resetToDefaults(),
  };
  return { pick, actions };
}

const sent = (params: unknown): Json => JSON.parse(JSON.stringify(params)) as Json;

describe('each design that the actions of the designer make', () => {
  it.each([1, 2, 3, 4, 5, 6])('comes through: seed %s', (seed) => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
    useDesignerStore.getState().setParams(DEFAULT_BIN_PARAMS);
    const { pick, actions } = makeActions(random(seed * 7919));
    const last: string[] = [];
    const refused: string[] = [];
    for (let step = 0; step < 400; step++) {
      const name = pick(Object.keys(actions));
      actions[name](useDesignerStore.getState());
      last.push(name);
      const params = sent(useDesignerStore.getState().params);
      const kept = toStorable(params);
      if (!kept) refused.push(`${step}: ${name}`);
      else expect(kept.params).toEqual(migrateParams(params));
    }
    expect(refused).toEqual([]);
  });
});
