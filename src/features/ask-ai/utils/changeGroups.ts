import type { ProposeChangesInput } from '@/agent/contract';
import { STAGING_ID, isFractional } from '@/core/constants';
import { sameOutline } from '@/core/cqrs/changeSet';
import type { Bin, Layout } from '@/core/types';
import type { TFunction } from '@/i18n';
import { lockValue, opNames, outlineValue } from './changePreview';
import { marginChangedValues, marginOpValues } from './marginValues';
import type { DesignNames } from './changePreview';

/** What a change set does, by kind, as the card sums it up: no places, only what changes. */
export interface HalfUnits {
  readonly column?: 'left' | 'right';
  readonly row?: 'front' | 'back';
}

export type ChangeGroup =
  | {
      readonly kind: 'add';
      readonly count: number;
      readonly size: string;
      /** What the bins of the group share besides their size: their category and layer. */
      readonly details: readonly string[];
      /** The labels of the labelled bins. */
      readonly names: readonly string[];
      /** What each bin holds, for the bins that the set fills. */
      readonly contents: readonly { readonly name: string; readonly holds: string }[];
    }
  | {
      readonly kind: 'category';
      readonly count: number;
      readonly categories: readonly { readonly name: string; readonly color: string | null }[];
    }
  | { readonly kind: 'layer'; readonly count: number }
  | {
      readonly kind: 'grid';
      /** The grid size before and after a resize; both absent when the set does not resize. */
      readonly from?: { readonly width: number; readonly depth: number };
      readonly to?: { readonly width: number; readonly depth: number };
      /** The grid shift in mm after the set, when the set shifts the grid. */
      readonly shift?: { readonly x: number; readonly y: number };
      readonly halfUnits?: HalfUnits;
    }
  | {
      readonly kind: 'shape';
      /** The size of the shape in mm, or Off for a rectangle. */
      readonly value: string;
      /** The measured drawer in mm that the shape records. */
      readonly measured?: { readonly width: number; readonly depth: number };
    }
  | { readonly kind: 'lowProfile'; readonly enabled: boolean }
  | { readonly kind: 'printBed'; readonly width: number; readonly depth: number }
  | {
      readonly kind: 'update';
      readonly count: number;
      readonly items: readonly { readonly name: string; readonly values: string }[];
    }
  | {
      readonly kind: 'move';
      readonly count: number;
      /** The layer that the bins move to, in a layout with more than one layer. */
      readonly details: readonly string[];
      readonly names: readonly string[];
    }
  | {
      readonly kind: 'stash' | 'delete';
      readonly count: number;
      readonly names: readonly string[];
    };

type NamedKind = 'stash' | 'delete';

function counted(names: readonly string[], t: TFunction): string[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) =>
    count === 1 ? name : t('askAi.change.group.repeated', { name, count: String(count) })
  );
}

function countedLines<T extends { readonly name: string }>(lines: readonly T[], t: TFunction): T[] {
  const equal = new Map<string, T[]>();
  for (const line of lines) {
    const key = JSON.stringify(line);
    equal.set(key, [...(equal.get(key) ?? []), line]);
  }
  return [...equal.values()].map((same) => ({
    ...same[0],
    name: counted(
      same.map((line) => line.name),
      t
    )[0],
  }));
}

const sidesOf = (drawer: Layout['drawer']): Required<HalfUnits> => ({
  column: drawer.fractionalEdgeX === 'start' ? 'left' : 'right',
  row: drawer.fractionalEdgeY === 'start' ? 'front' : 'back',
});

function movedHalfUnits(
  half: HalfUnits,
  layout: Layout,
  after: Layout | null,
  size: { readonly width: number; readonly depth: number }
): HalfUnits | null {
  const before = sidesOf(layout.drawer);
  const end = after === null ? { ...before, ...half } : sidesOf(after.drawer);
  const moved: HalfUnits = {
    ...(half.column !== undefined && isFractional(size.width) && end.column !== before.column
      ? { column: end.column }
      : {}),
    ...(half.row !== undefined && isFractional(size.depth) && end.row !== before.row
      ? { row: end.row }
      : {}),
  };
  return moved.column === undefined && moved.row === undefined ? null : moved;
}

/**
 * The set's ops grouped by kind, in this order: the grid, added bins by size,
 * layers, categories, moves, updates, the stash, deletes. `after` is the layout that
 * the set makes, for the colors of new categories; null when it does not apply.
 */
export function changeGroups(
  input: ProposeChangesInput,
  layout: Layout,
  after: Layout | null,
  t: TFunction,
  locale: string,
  designs?: DesignNames,
  /** The id that the set gives each ref, from the same simulation as `after`. */
  refs: Readonly<Record<string, string>> = {}
): ChangeGroup[] {
  const on = opNames(
    input,
    layout,
    t,
    locale,
    designs,
    after === null ? undefined : { layout: after, refs }
  );
  const added = new Map<
    string,
    {
      count: number;
      size: string;
      details: string[];
      names: string[];
      contents: { name: string; holds: string }[];
    }
  >();
  const categories: { name: string; color: string | null }[] = [];
  // Each bin counts once: its last move, stash or delete is where it ends,
  // and its updates merge into one row.
  const fates = new Map<string, { kind: 'move' | NamedKind; details: string[]; label: string }>();
  const updates = new Map<string, { name: string; values: string[] }>();
  const keyOf = (target: { id: string } | { ref: string }): string =>
    'id' in target ? `id:${target.id}` : `ref:${target.ref}`;
  let layers = 0;
  let grid: { width: number; depth: number } | null = null;
  let shift: { x: number; y: number } | null = null;
  let half: HalfUnits | null = null;
  let lowProfile: boolean | null = null;
  let shaped = false;
  let bed: { width: number; depth: number } | null = null;
  const known = new Set(layout.categories.map((category) => category.id));
  const colorOf = (name: string): string | null =>
    after?.categories.find((category) => !known.has(category.id) && category.name === name)
      ?.color ?? null;

  for (const op of input.ops) {
    switch (op.op) {
      case 'addBin': {
        const size = t('askAi.change.group.size', {
          width: String(op.width),
          depth: String(op.depth),
          height: String(op.height),
        });
        // Bins share a row only when they share all that the card says of them.
        const stash = on.inStash(op.layer);
        const details = [
          ...(stash ? [t('askAi.change.inStash')] : []),
          ...(op.category ? [on.category(op.category)] : []),
          ...(on.layered && !stash ? [t('askAi.change.layer', { layer: on.layer(op.layer) })] : []),
        ];
        const key = [size, ...details].join('|');
        const group = added.get(key) ?? { count: 0, size, details, names: [], contents: [] };
        group.count++;
        const label = op.label?.trim() ?? '';
        // A bin shows on one line: its contents line names it.
        if (op.items && op.items.length > 0) {
          group.contents.push({
            name: label || t('askAi.change.aBin'),
            holds: on.items(op.items),
          });
        } else if (label) group.names.push(label);
        added.set(key, group);
        break;
      }
      case 'addCategory':
        categories.push({ name: op.name, color: colorOf(op.name) });
        break;
      case 'addLayer':
        layers++;
        break;
      case 'setGridSize':
        grid = { width: op.width, depth: op.depth };
        break;
      case 'setDrawerOutline':
        shaped = true;
        break;
      case 'setGridShift':
        shift = on.shifted(op);
        break;
      case 'setHalfUnitEdge':
        half = {
          ...(half ?? {}),
          ...(op.column ? { column: op.column } : {}),
          ...(op.row ? { row: op.row } : {}),
        };
        break;
      case 'setLowProfileBase':
        lowProfile = op.enabled;
        break;
      case 'setPrintBed':
        bed = { width: op.width, depth: op.depth ?? op.width };
        break;
      case 'moveBin': {
        const label = on.label(op.bin);
        if (on.inStash(op.layer)) {
          fates.set(keyOf(op.bin), { kind: 'stash', details: [], label });
          break;
        }
        // The map shows no layer, so a move names the layer that it goes to.
        const details = on.layered ? [t('askAi.change.layer', { layer: on.layer(op.layer) })] : [];
        fates.set(keyOf(op.bin), { kind: 'move', details, label });
        break;
      }
      case 'stashBin':
        fates.set(keyOf(op.bin), { kind: 'stash', details: [], label: on.label(op.bin) });
        break;
      case 'deleteBin':
        fates.set(keyOf(op.bin), { kind: 'delete', details: [], label: on.label(op.bin) });
        break;
      case 'updateBin': {
        const update = updates.get(keyOf(op.bin)) ?? { name: on.name(op.bin), values: [] };
        // With a simulation, the layout after the set names the margin, as Apply leaves it.
        const margin = after === null ? [] : marginOpValues(op.set, t);
        for (const value of on.updateValues(op)) {
          if (!update.values.includes(value) && !margin.includes(value)) update.values.push(value);
        }
        updates.set(keyOf(op.bin), update);
        break;
      }
      default: {
        const _exhaustive: never = op;
        return _exhaustive;
      }
    }
    on.note(op);
  }

  // A margin update writes what the inspector would: a taper fills in its defaults.
  if (after !== null) {
    const was = new Map<string, Bin>(layout.bins.map((bin) => [bin.id, bin]));
    const ends = new Map<string, Bin>(after.bins.map((bin) => [bin.id, bin]));
    for (const [key, update] of updates) {
      const ref = key.slice('ref:'.length);
      const id = key.startsWith('id:')
        ? key.slice('id:'.length)
        : Object.hasOwn(refs, ref)
          ? refs[ref]
          : undefined;
      const end = id === undefined ? undefined : ends.get(id);
      if (id === undefined || end === undefined) continue;
      // A resize of a locked bin unlocks it and can lock it again: only the net change shows.
      const locks = [lockValue(false, t), lockValue(true, t)];
      const others = update.values.filter((value) => !locks.includes(value));
      if (others.length < update.values.length) {
        const locked = end.locked === true;
        const moved = locked !== (was.get(id)?.locked === true);
        update.values = moved || others.length === 0 ? [...others, lockValue(locked, t)] : others;
      }
      const before = was.get(id) ?? { ...end, extendToMargin: undefined, marginTaper: undefined };
      for (const value of marginChangedValues(before, end, t)) {
        if (!update.values.includes(value)) update.values.push(value);
      }
    }
  }

  // A resize, a drawer shape, a shift or a half-unit move stashes the bins that no longer fit with no op of their
  // own, so the layout after the set names them, by their last label. An earlier op on the same bin
  // does not hide where it ends, and a later move back does not take a bin out of the stash.
  const halfUnits =
    half === null
      ? null
      : movedHalfUnits(half, layout, after, after?.drawer ?? grid ?? layout.drawer);
  if ((grid !== null || shift !== null || half !== null || shaped) && after !== null) {
    const ends = new Map(after.bins.map((bin) => [bin.id, bin]));
    for (const bin of layout.bins) {
      const end = ends.get(bin.id);
      if (bin.layerId === STAGING_ID || end?.layerId !== STAGING_ID) continue;
      fates.set(`id:${bin.id}`, { kind: 'stash', details: [], label: end.label.trim() });
    }
  }

  const groups: ChangeGroup[] = [];
  if (grid !== null || shift !== null || halfUnits !== null) {
    groups.push({
      kind: 'grid',
      ...(grid !== null
        ? { from: { width: layout.drawer.width, depth: layout.drawer.depth }, to: grid }
        : {}),
      ...(shift !== null ? { shift } : {}),
      ...(halfUnits !== null ? { halfUnits } : {}),
    });
  }
  if (shaped && after !== null) {
    const was = layout.drawer.measuredMm;
    const now = after.drawer.measuredMm;
    const measured =
      now !== undefined && (was?.width !== now.width || was.depth !== now.depth)
        ? { width: now.width, depth: now.depth }
        : null;
    // A set can draw a shape and take it off again, and the size that the shape recorded stays.
    if (measured !== null || !sameOutline(layout, after)) {
      groups.push({
        kind: 'shape',
        value: outlineValue(after.drawer.outline, t),
        ...(measured === null ? {} : { measured }),
      });
    }
  }
  if (lowProfile !== null && lowProfile !== (layout.lowProfileBase === true)) {
    groups.push({ kind: 'lowProfile', enabled: lowProfile });
  }
  if (
    bed !== null &&
    (bed.width !== layout.printBedSize ||
      bed.depth !== (layout.printBedDepth ?? layout.printBedSize))
  ) {
    groups.push({ kind: 'printBed', ...bed });
  }
  for (const group of added.values()) {
    groups.push({
      kind: 'add',
      ...group,
      names: counted(group.names, t),
      contents: countedLines(group.contents, t),
    });
  }
  if (layers > 0) groups.push({ kind: 'layer', count: layers });
  if (categories.length > 0) {
    groups.push({ kind: 'category', count: categories.length, categories });
  }
  const moves = new Map<string, { count: number; details: string[]; names: string[] }>();
  const named: Record<NamedKind, { count: number; names: string[] }> = {
    stash: { count: 0, names: [] },
    delete: { count: 0, names: [] },
  };
  for (const fate of fates.values()) {
    if (fate.kind !== 'move') {
      named[fate.kind].count++;
      if (fate.label) named[fate.kind].names.push(fate.label);
      continue;
    }
    const key = fate.details.join('|');
    const group = moves.get(key) ?? { count: 0, details: fate.details, names: [] };
    group.count++;
    if (fate.label) group.names.push(fate.label);
    moves.set(key, group);
  }
  for (const group of moves.values()) {
    groups.push({ kind: 'move', ...group, names: counted(group.names, t) });
  }
  // A bin that the set deletes shows as deleted only.
  const items = [...updates]
    .filter(([key, update]) => fates.get(key)?.kind !== 'delete' && update.values.length > 0)
    .map(([, update]) => ({ name: update.name, values: on.values.format(update.values) }));
  if (items.length > 0) {
    groups.push({ kind: 'update', count: items.length, items: countedLines(items, t) });
  }
  for (const kind of ['stash', 'delete'] as const) {
    if (named[kind].count > 0) {
      groups.push({ kind, count: named[kind].count, names: counted(named[kind].names, t) });
    }
  }
  return groups;
}
