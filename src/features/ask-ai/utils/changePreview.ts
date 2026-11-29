import { proposeChangesInput } from '@/agent/contract';
import type { ProposeChangesInput } from '@/agent/contract';
import { prepareChanges } from '@/agent/reader/changes';
import type { OpenLayout } from '@/agent/reader/changes';
import { STAGING_ID } from '@/core/constants';
import type { Bin, Layout } from '@/core/types';
import type { TFunction } from '@/i18n';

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
}

export type ChangePreview =
  | {
      readonly kind: 'preview';
      readonly lines: readonly string[];
      readonly grid: { readonly width: number; readonly depth: number };
      readonly bins: readonly PreviewBin[];
      readonly stashed: number;
    }
  | { readonly kind: 'refused'; readonly lines: readonly string[]; readonly reason: string }
  | { readonly kind: 'unavailable'; readonly lines: readonly string[] };

const n = (value: number): string => String(value);
// A bin that the layout does not have refuses the set, but its line still reads.
const shown = (value: number): string => (Number.isNaN(value) ? '?' : n(value));

type Target = { readonly id: string } | { readonly ref: string };
const keyOf = (target: Target): string =>
  'id' in target ? `id:${target.id}` : `ref:${target.ref}`;

/**
 * Each op in the reader's words, with bins, layers and categories named as
 * the reader knows them, and every value that an op sets. The map shows no
 * height, contents or layer, so the lines carry them.
 */
export function describeOps(
  input: ProposeChangesInput,
  layout: Layout,
  t: TFunction,
  locale: string
): string[] {
  const labels = new Map(layout.bins.map((bin) => [`id:${bin.id}`, bin.label]));
  const sizes = new Map<string, readonly [number, number]>(
    layout.bins.map((bin) => [`id:${bin.id}`, [bin.width, bin.depth]])
  );
  const categories = new Map(layout.categories.map((c) => [`id:${c.id}`, c.name]));
  const layers = new Map(layout.layers.map((layer, i) => [`id:${layer.id}`, i + 1]));
  // A layout with one layer leaves the layer out of every line.
  const layered = layout.layers.length + input.ops.filter((op) => op.op === 'addLayer').length > 1;
  const values = new Intl.ListFormat(locale, { type: 'unit' });
  const names = new Intl.ListFormat(locale, { type: 'conjunction' });
  const name = (target: Target): string => {
    const label = labels.get(keyOf(target));
    return label && label.trim() !== '' ? label : t('askAi.change.aBin');
  };
  const layerOf = (target: Target): string => {
    const number = layers.get(keyOf(target));
    return number === undefined ? '?' : n(number);
  };
  const category = (target: Target): string =>
    t('askAi.change.category', {
      name: categories.get(keyOf(target)) ?? ('id' in target ? target.id : target.ref),
    });
  const items = (list: readonly string[]): string =>
    list.length === 0
      ? t('askAi.change.noItems')
      : t('askAi.change.items', { items: names.format(list) });
  const inStash = (target: Target): boolean => 'id' in target && target.id === STAGING_ID;

  return input.ops.map((op) => {
    switch (op.op) {
      case 'addBin': {
        if (op.ref) {
          labels.set(`ref:${op.ref}`, op.label ?? '');
          sizes.set(`ref:${op.ref}`, [op.width, op.depth]);
        }
        const [width, depth] = [n(op.width), n(op.depth)];
        const stash = inStash(op.layer);
        const details = values.format([
          stash
            ? t('askAi.change.placeStash', { width, depth })
            : t('askAi.change.place', { width, depth, x: n(op.x), y: n(op.y) }),
          ...(layered && !stash ? [t('askAi.change.layer', { layer: layerOf(op.layer) })] : []),
          t('askAi.change.height', { height: n(op.height) }),
          ...(op.category ? [category(op.category)] : []),
          ...(op.items && op.items.length > 0 ? [items(op.items)] : []),
        ]);
        return op.label
          ? t('askAi.change.addBin', { label: op.label, details })
          : t('askAi.change.addBinUnlabeled', { details });
      }
      case 'updateBin': {
        const key = keyOf(op.bin);
        const label = name(op.bin);
        const { set } = op;
        const changes: string[] = [];
        if (set.width !== undefined || set.depth !== undefined) {
          const [width, depth] = sizes.get(key) ?? [Number.NaN, Number.NaN];
          const size = [set.width ?? width, set.depth ?? depth] as const;
          sizes.set(key, size);
          changes.push(t('askAi.change.size', { width: shown(size[0]), depth: shown(size[1]) }));
        }
        if (set.height !== undefined) {
          changes.push(t('askAi.change.height', { height: n(set.height) }));
        }
        if (set.label !== undefined) {
          labels.set(key, set.label);
          changes.push(
            set.label === ''
              ? t('askAi.change.noName')
              : t('askAi.change.rename', { label: set.label })
          );
        }
        if (set.category !== undefined) changes.push(category(set.category));
        if (set.items !== undefined) changes.push(items(set.items));
        return t('askAi.change.updateBin', { label, changes: values.format(changes) });
      }
      case 'moveBin': {
        const label = name(op.bin);
        const [x, y] = [n(op.x), n(op.y)];
        if (inStash(op.layer)) return t('askAi.change.stashBin', { label });
        return layered
          ? t('askAi.change.moveBinLayer', { label, x, y, layer: layerOf(op.layer) })
          : t('askAi.change.moveBin', { label, x, y });
      }
      case 'stashBin':
        return t('askAi.change.stashBin', { label: name(op.bin) });
      case 'deleteBin':
        return t('askAi.change.deleteBin', { label: name(op.bin) });
      case 'addCategory':
        categories.set(`ref:${op.ref}`, op.name);
        return t('askAi.change.addCategory', { name: op.name });
      case 'addLayer':
        layers.set(`ref:${op.ref}`, layers.size + 1);
        return t('askAi.change.addLayer');
      default: {
        const _exhaustive: never = op;
        return String(_exhaustive);
      }
    }
  });
}

// What the card outlines: a set that clears or replaces the items changes the bin too.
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
  ]);

/**
 * The set run on the layout as it is now, for the card: what each op does,
 * and the drawer after it, with the bins it adds or changes marked.
 */
export function previewChanges(
  open: OpenLayout | null,
  input: unknown,
  t: TFunction,
  locale: string
): ChangePreview {
  const parsed = proposeChangesInput.safeParse(input);
  const lines = parsed.success && open ? describeOps(parsed.data, open.layout, t, locale) : [];
  const prepared = prepareChanges(open, input);
  if (prepared.kind === 'unavailable') return { kind: 'unavailable', lines };
  if (prepared.kind === 'refused') {
    const reason = prepared.data.outcome === 'refused' ? prepared.data.reason : '';
    return { kind: 'refused', lines, reason };
  }
  const before = new Map((open?.layout.bins ?? []).map((bin) => [bin.id, placeOf(bin)]));
  const after = prepared.result.layout;
  const layerOf = new Map(after.layers.map((layer, i) => [layer.id, i + 1]));
  const colorOf = new Map(after.categories.map((category) => [category.id, category.color]));
  return {
    kind: 'preview',
    lines,
    grid: { width: after.drawer.width, depth: after.drawer.depth },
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
        changed: before.get(bin.id) !== placeOf(bin),
      })),
    stashed: after.bins.filter((bin) => bin.layerId === STAGING_ID).length,
  };
}
