import { proposeChangesInput } from '@/agent/contract';
import type { ProposeChangesInput } from '@/agent/contract';
import { prepareChanges } from '@/agent/reader/changes';
import type { OpenLayout } from '@/agent/reader/changes';
import { STAGING_ID } from '@/core/constants';
import { isErr } from '@/core/result';
import { sameOutline } from '@/core/cqrs/changeSet';
import type { SimulatedChangeSet } from '@/core/cqrs/changeSet';
import { designId, gridUnits } from '@/core/types';
import type { Bin, BinCellMask, BinId, DrawerOutline, Layout, SlantConfig } from '@/core/types';
import type { PlanMapSource } from '@/shared/plan/planMapView';
import { placedCellMask } from '@/shared/utils/binShape';
import { outlineOnGrid } from '@/shared/utils/outlineOnGrid';
import { outlineBounds } from '@/shared/utils/drawerOutlineGeometry';
import type { OutlinePoint } from '@/shared/utils/drawerOutlineGeometry';
import { outlineFromPoints } from '@/shared/utils/outlinePoints';
import { linkedDesignSlant, slantHeldUprightBy } from '@/shared/utils/placedSlant';
import type { TFunction } from '@/i18n';
import { unitList } from './listFormat';
import { marginOpValues } from './marginValues';

/** The name of each design that a set links a bin to, by its id. */
export type DesignNames = Readonly<Record<string, string>>;

export interface PreviewBin {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
  readonly layer: number;
  readonly color: string;
  /** Added or changed by the set. */
  readonly changed: boolean;
  readonly cellMask?: BinCellMask;
  readonly halfTurned?: boolean;
}

export type ChangePreview =
  | {
      readonly kind: 'preview';
      readonly lines: readonly string[];
      readonly grid: PlanMapSource['grid'];
      readonly bins: readonly PreviewBin[];
      /** The drawer shape after the set, in grid units. */
      readonly outline?: readonly OutlinePoint[];
      readonly stashed: number;
      /** The layout that the set makes. */
      readonly after: Layout;
      readonly refs: Readonly<Record<string, string>>;
    }
  | { readonly kind: 'refused'; readonly lines: readonly string[]; readonly reason: string }
  | { readonly kind: 'unavailable'; readonly lines: readonly string[] };

const n = (value: number): string => String(value);
// A bin that the layout does not have refuses the set, but its line still reads.
const shown = (value: number): string => (Number.isNaN(value) ? '?' : n(value));

type Target = { readonly id: string } | { readonly ref: string };
const keyOf = (target: Target): string =>
  'id' in target ? `id:${target.id}` : `ref:${target.ref}`;

type ChangeOp = ProposeChangesInput['ops'][number];

export const lockValue = (locked: boolean, t: TFunction): string =>
  t('askAi.change.setting', {
    setting: t('inspector.lockSize'),
    value: t(locked ? 'askAi.setting.on' : 'askAi.setting.off'),
  });

export function outlineValue(outline: DrawerOutline | undefined, t: TFunction): string {
  if (outline === undefined) return t('askAi.setting.off');
  const { minX, minY, maxX, maxY } = outlineBounds(outline);
  const mm = (value: number): string => n(Math.round(value * 10) / 10);
  return `${mm(maxX - minX)} × ${mm(maxY - minY)} mm`;
}

function outlineLine(op: Extract<ChangeOp, { op: 'setDrawerOutline' }>, t: TFunction): string {
  const drawn = op.points === null ? null : outlineFromPoints(op.points);
  // A shape that cannot be drawn refuses the set, but its line still reads.
  const value =
    drawn !== null && isErr(drawn)
      ? '?'
      : outlineValue(drawn === null ? undefined : drawn.value, t);
  return t('askAi.change.setting', { setting: t('drawerShape.toggle'), value });
}

export function slantOpValues(
  slant: SlantConfig | null | undefined,
  t: TFunction,
  designSlant?: SlantConfig
): string[] {
  if (slant === undefined) return [];
  const setting = (key: string, value: string): string =>
    t('askAi.change.setting', { setting: t(key), value });
  const onOff = (on: boolean): string => t(on ? 'askAi.setting.on' : 'askAi.setting.off');
  // null removes only the bin's own slant: a linked design that leans still leans the bin.
  const shown = slant ?? designSlant;
  if (shown === undefined) return [setting('binDesigner.slant.title', onOff(false))];
  return [
    setting('binDesigner.slant.title', onOff(true)),
    t('askAi.change.settingDegrees', {
      setting: t('binDesigner.slant.angle'),
      value: String(shown.angleDeg),
    }),
    setting('binDesigner.slant.side', t(`binDesigner.overhang.side.${shown.side}`)),
    setting('binDesigner.slant.endSupport', onOff(shown.endSupport === true)),
  ];
}

/**
 * What the ops of one set name, as the reader knows it: the labels, sizes,
 * categories and layers of the layout, and those that earlier ops add or
 * change. Walk the ops in order with `note`, so a later op sees what an
 * earlier one did.
 */
export function opNames(
  input: ProposeChangesInput,
  layout: Layout,
  t: TFunction,
  locale: string,
  designs: DesignNames = {},
  result?: Pick<SimulatedChangeSet, 'layout' | 'refs'>
) {
  const labels = new Map(layout.bins.map((bin) => [`id:${bin.id}`, bin.label]));
  const sizes = new Map<string, readonly [number, number]>(
    layout.bins.map((bin) => [`id:${bin.id}`, [bin.width, bin.depth]])
  );
  const turned = new Map(layout.bins.map((bin) => [`id:${bin.id}`, bin.halfTurned === true]));
  const links = new Map<string, string | undefined>(
    layout.bins.map((bin) => [`id:${bin.id}`, bin.linkedDesignId])
  );
  const categories = new Map(layout.categories.map((c) => [`id:${c.id}`, c.name]));
  const layers = new Map(layout.layers.map((layer, i) => [`id:${layer.id}`, i + 1]));
  const values = unitList(locale);
  const names = new Intl.ListFormat(locale, { type: 'conjunction' });
  let shift = { x: layout.drawer.gridShiftX ?? 0, y: layout.drawer.gridShiftY ?? 0 };
  const shifted = (op: Extract<ChangeOp, { op: 'setGridShift' }>) => ({
    x: op.x ?? shift.x,
    y: op.y ?? shift.y,
  });
  const label = (target: Target): string => labels.get(keyOf(target))?.trim() ?? '';
  const items = (list: readonly string[]): string =>
    list.length === 0
      ? t('askAi.change.noItems')
      : t('askAi.change.items', { items: names.format(list) });
  const category = (target: Target): string =>
    t('askAi.change.category', {
      name: categories.get(keyOf(target)) ?? ('id' in target ? target.id : target.ref),
    });
  return {
    values,
    names,
    // A layout with one layer leaves the layer out of every line.
    layered: layout.layers.length + input.ops.filter((op) => op.op === 'addLayer').length > 1,
    /** The bin's label, or "a bin" when it has none. */
    name: (target: Target): string => label(target) || t('askAi.change.aBin'),
    /** The bin's label, or an empty string. */
    label,
    layer: (target: Target): string => {
      const number = layers.get(keyOf(target));
      return number === undefined ? '?' : n(number);
    },
    category,
    items,
    inStash: (target: Target): boolean => 'id' in target && target.id === STAGING_ID,
    shifted,
    /** Each value that an update sets, in the reader's words. */
    updateValues(op: Extract<ChangeOp, { op: 'updateBin' }>): string[] {
      const key = keyOf(op.bin);
      const { set } = op;
      const changes: string[] = [];
      if (set.width !== undefined || set.depth !== undefined) {
        const [width, depth] = sizes.get(key) ?? [Number.NaN, Number.NaN];
        const size = [set.width ?? width, set.depth ?? depth] as const;
        changes.push(t('askAi.change.size', { width: shown(size[0]), depth: shown(size[1]) }));
      }
      if (set.height !== undefined) {
        changes.push(t('askAi.change.height', { height: n(set.height) }));
      }
      if (set.label !== undefined) {
        changes.push(
          set.label === ''
            ? t('askAi.change.noName')
            : t('askAi.change.rename', { label: set.label })
        );
      }
      if (set.category !== undefined) changes.push(category(set.category));
      if (set.items !== undefined) changes.push(items(set.items));
      if (set.design === null) changes.push(t('askAi.change.noDesign'));
      else if (set.design !== undefined) {
        const name = Object.hasOwn(designs, set.design) ? designs[set.design] : set.design;
        changes.push(t('askAi.change.design', { name }));
      }
      if (set.locked !== undefined) changes.push(lockValue(set.locked, t));
      changes.push(...marginOpValues(set, t));
      const link = set.design === undefined ? links.get(key) : (set.design ?? undefined);
      const [width, depth] = sizes.get(key) ?? [Number.NaN, Number.NaN];
      const id = 'id' in op.bin ? op.bin.id : result?.refs[op.bin.ref];
      const applied = result?.layout.bins.find((bin) => bin.id === id);
      // The overhang that holds a bin upright reads the drawer, so ask the layout that Apply leaves.
      const upright =
        result !== undefined &&
        applied !== undefined &&
        slantHeldUprightBy(applied, result.layout) === 'overhang';
      const designSlant =
        set.slant === null && link !== undefined && !upright
          ? linkedDesignSlant({
              linkedDesignId: designId(link),
              width: gridUnits(set.width ?? width),
              depth: gridUnits(set.depth ?? depth),
              halfTurned: turned.get(key) === true,
            })
          : undefined;
      changes.push(...slantOpValues(set.slant, t, designSlant));
      return changes;
    },
    /** Records what the op adds or renames, for the ops after it. */
    note(op: ChangeOp): void {
      if (op.op === 'addBin' && op.ref) {
        labels.set(`ref:${op.ref}`, op.label ?? '');
        sizes.set(`ref:${op.ref}`, [op.width, op.depth]);
      } else if (op.op === 'updateBin') {
        const key = keyOf(op.bin);
        const [width, depth] = sizes.get(key) ?? [Number.NaN, Number.NaN];
        sizes.set(key, [op.set.width ?? width, op.set.depth ?? depth]);
        if (op.set.label !== undefined) labels.set(key, op.set.label);
        if (op.set.design !== undefined) links.set(key, op.set.design ?? undefined);
      } else if (op.op === 'addCategory') {
        categories.set(`ref:${op.ref}`, op.name);
      } else if (op.op === 'addLayer') {
        layers.set(`ref:${op.ref}`, layers.size + 1);
      } else if (op.op === 'setGridShift') {
        shift = shifted(op);
      }
    },
  };
}

/**
 * Each op in the reader's words, with bins, layers and categories named as
 * the reader knows them, and every value that an op sets. The map shows no
 * height, contents or layer, so the lines carry them.
 */
export function describeOps(
  input: ProposeChangesInput,
  layout: Layout,
  t: TFunction,
  locale: string,
  designs?: DesignNames,
  result?: SimulatedChangeSet
): string[] {
  const on = opNames(input, layout, t, locale, designs, result);
  return input.ops.map((op) => {
    const line = describeOp(op, on, t);
    on.note(op);
    return line;
  });
}

export function halfUnitTitles(
  sides: { readonly column?: 'left' | 'right'; readonly row?: 'front' | 'back' },
  t: TFunction
): string[] {
  return [
    ...(sides.column === 'left' ? [t('sidebar.halfBinLeft')] : []),
    ...(sides.column === 'right' ? [t('sidebar.halfBinRight')] : []),
    ...(sides.row === 'front' ? [t('sidebar.halfBinBottom')] : []),
    ...(sides.row === 'back' ? [t('sidebar.halfBinTop')] : []),
  ];
}

function describeOp(op: ChangeOp, on: ReturnType<typeof opNames>, t: TFunction): string {
  switch (op.op) {
    case 'addBin': {
      const [width, depth] = [n(op.width), n(op.depth)];
      const stash = on.inStash(op.layer);
      const details = on.values.format([
        stash
          ? t('askAi.change.placeStash', { width, depth })
          : t('askAi.change.place', { width, depth, x: n(op.x), y: n(op.y) }),
        ...(on.layered && !stash ? [t('askAi.change.layer', { layer: on.layer(op.layer) })] : []),
        t('askAi.change.height', { height: n(op.height) }),
        ...(op.category ? [on.category(op.category)] : []),
        ...(op.items && op.items.length > 0 ? [on.items(op.items)] : []),
      ]);
      return op.label
        ? t('askAi.change.addBin', { label: op.label, details })
        : t('askAi.change.addBinUnlabeled', { details });
    }
    case 'updateBin':
      return t('askAi.change.updateBin', {
        label: on.name(op.bin),
        changes: on.values.format(on.updateValues(op)),
      });
    case 'moveBin': {
      const label = on.name(op.bin);
      const [x, y] = [n(op.x), n(op.y)];
      if (on.inStash(op.layer)) return t('askAi.change.stashBin', { label });
      return on.layered
        ? t('askAi.change.moveBinLayer', { label, x, y, layer: on.layer(op.layer) })
        : t('askAi.change.moveBin', { label, x, y });
    }
    case 'stashBin':
      return t('askAi.change.stashBin', { label: on.name(op.bin) });
    case 'deleteBin':
      return t('askAi.change.deleteBin', { label: on.name(op.bin) });
    case 'addCategory':
      return t('askAi.change.addCategory', { name: op.name });
    case 'addLayer':
      return t('askAi.change.addLayer');
    case 'setGridSize':
      return t('askAi.change.setGridSize', { width: n(op.width), depth: n(op.depth) });
    case 'setDrawerOutline':
      return outlineLine(op, t);
    case 'setGridShift': {
      const { x, y } = on.shifted(op);
      return t('askAi.change.setGridShift', { x: n(x), y: n(y) });
    }
    case 'setHalfUnitEdge':
      return on.values.format(halfUnitTitles(op, t));
    case 'setLowProfileBase':
      return t('undo.lowProfileBaseChanged');
    case 'setPrintBed':
      return t('askAi.change.setPrintBed', { width: n(op.width), depth: n(op.depth ?? op.width) });
    default: {
      const _exhaustive: never = op;
      return String(_exhaustive);
    }
  }
}

const shapeOf = (bin: Bin): string | null => placedCellMask(bin)?.cells.join('') ?? null;

const slantOf = ({ slant }: Bin): unknown[] | null =>
  slant === undefined ? null : [slant.angleDeg, slant.side, slant.endSupport === true];

const taperOf = ({ marginTaper: taper }: Bin): unknown[] | null =>
  taper === undefined
    ? null
    : [
        taper.enabled ?? null,
        taper.profile,
        taper.bandHeight,
        taper.flare ?? null,
        taper.angleDeg ?? null,
      ];

// What the card outlines: a set that clears or replaces the items, or that
// links the bin to a design, changes the bin too.
const placeOf = (bin: Bin): string =>
  JSON.stringify([
    bin.layerId,
    bin.x,
    bin.y,
    bin.width,
    bin.depth,
    bin.height,
    bin.label,
    bin.category,
    (bin.items ?? []).map((item) => [item.name, item.qty ?? null, item.note ?? null]),
    bin.linkedDesignId ?? null,
    shapeOf(bin),
    bin.extendToMargin === true,
    taperOf(bin),
    slantOf(bin),
    bin.locked === true,
  ]);

const footprintOf = (bin: Bin): string =>
  JSON.stringify([bin.layerId, bin.x, bin.y, bin.width, bin.depth, shapeOf(bin)]);

export interface PlaceChanges {
  /** Each bin on a layer that a set adds or changes, as it ends up. */
  readonly bins: readonly Bin[];
  /** The bins on a layer that leave their place: moved, resized, stashed or deleted. */
  readonly leaving: readonly BinId[];
}

/** What a set changes on the grid, from the layout before it and the layout after it. */
export function placeChanges(before: Layout, after: Layout): PlaceChanges {
  const was = new Map(before.bins.map((bin) => [bin.id, bin]));
  const ends = new Map(after.bins.map((bin) => [bin.id, bin]));
  const onLayer = (bin: Bin): boolean => bin.layerId !== STAGING_ID;
  return {
    bins: after.bins.filter((bin) => {
      const prior = was.get(bin.id);
      return onLayer(bin) && (prior === undefined || placeOf(prior) !== placeOf(bin));
    }),
    leaving: before.bins
      .filter((bin) => {
        const end = ends.get(bin.id);
        return onLayer(bin) && (end === undefined || footprintOf(end) !== footprintOf(bin));
      })
      .map((bin) => bin.id),
  };
}

export function frameChanges(
  before: Layout,
  after: Layout
): { readonly resized: boolean; readonly reshaped: boolean } {
  return {
    resized:
      after.drawer.width !== before.drawer.width || after.drawer.depth !== before.drawer.depth,
    reshaped: !sameOutline(before, after),
  };
}

/**
 * How much of `changes` the grid can show, one layer at a time: all on the open
 * layer, a part on other layers of the layout, or a part on a layer that the
 * set adds, which no one can open before Apply.
 */
export type GridReach = 'open' | 'layers' | 'newLayer';

export function gridReach(changes: PlaceChanges, before: Layout, layerId: string): GridReach {
  const live = new Set<string>(before.layers.map((layer) => layer.id));
  if (changes.bins.some((bin) => !live.has(bin.layerId))) return 'newLayer';
  const leaves = new Set<string>(changes.leaving);
  const past =
    changes.bins.some((bin) => bin.layerId !== layerId) ||
    before.bins.some((bin) => leaves.has(bin.id) && bin.layerId !== layerId);
  return past ? 'layers' : 'open';
}

/**
 * The set run on the layout as it is now, for the card: what each op does,
 * and the drawer after it, with the bins it adds or changes marked.
 */
export function previewChanges(
  open: OpenLayout | null,
  input: unknown,
  t: TFunction,
  locale: string,
  designs?: DesignNames
): ChangePreview {
  const parsed = proposeChangesInput.safeParse(input);
  const prepared = prepareChanges(open, input);
  const result = prepared.kind === 'preview' ? prepared.result : undefined;
  const lines =
    parsed.success && open ? describeOps(parsed.data, open.layout, t, locale, designs, result) : [];
  if (prepared.kind === 'unavailable') return { kind: 'unavailable', lines };
  if (prepared.kind === 'refused') {
    const reason = prepared.data.outcome === 'refused' ? prepared.data.reason : '';
    return { kind: 'refused', lines, reason };
  }
  const after = prepared.result.layout;
  const changed = new Set(
    (open ? placeChanges(open.layout, after).bins : after.bins).map((bin) => bin.id)
  );
  const outline = outlineOnGrid(after);
  const layerOf = new Map(after.layers.map((layer, i) => [layer.id, i + 1]));
  const colorOf = new Map(after.categories.map((category) => [category.id, category.color]));
  return {
    kind: 'preview',
    lines,
    grid: {
      width: after.drawer.width,
      depth: after.drawer.depth,
      ...(after.drawer.fractionalEdgeX === 'start' ? { fractionalEdgeX: 'start' } : {}),
      ...(after.drawer.fractionalEdgeY === 'start' ? { fractionalEdgeY: 'start' } : {}),
    },
    bins: after.bins
      .filter((bin) => bin.layerId !== STAGING_ID)
      .map((bin) => ({
        label: bin.label,
        x: bin.x,
        y: bin.y,
        width: bin.width,
        depth: bin.depth,
        layer: layerOf.get(bin.layerId) ?? 1,
        color: colorOf.get(bin.category) ?? '#94a3b8',
        changed: changed.has(bin.id),
        ...(bin.cellMask ? { cellMask: bin.cellMask } : {}),
        ...(bin.halfTurned === true ? { halfTurned: true } : {}),
      })),
    ...(outline === undefined ? {} : { outline }),
    stashed: after.bins.filter((bin) => bin.layerId === STAGING_ID).length,
    after,
    refs: prepared.result.refs,
  };
}
