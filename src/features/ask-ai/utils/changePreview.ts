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
 * Each op in the reader's words, with bins and categories named as the
 * reader knows them, and every value that an update sets.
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
  const values = new Intl.ListFormat(locale, { type: 'unit' });
  const names = new Intl.ListFormat(locale, { type: 'conjunction' });
  const name = (target: Target): string => {
    const label = labels.get(keyOf(target));
    return label && label.trim() !== '' ? label : t('askAi.change.aBin');
  };
  return input.ops.map((op) => {
    switch (op.op) {
      case 'addBin': {
        if (op.ref) {
          labels.set(`ref:${op.ref}`, op.label ?? '');
          sizes.set(`ref:${op.ref}`, [op.width, op.depth]);
        }
        const [width, depth, x, y] = [n(op.width), n(op.depth), n(op.x), n(op.y)];
        return op.label
          ? t('askAi.change.addBin', { width, depth, x, y, label: op.label })
          : t('askAi.change.addBinUnlabeled', { width, depth, x, y });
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
        if (set.category !== undefined) {
          const category = categories.get(keyOf(set.category));
          const fallback = 'id' in set.category ? set.category.id : set.category.ref;
          changes.push(t('askAi.change.category', { name: category ?? fallback }));
        }
        if (set.items !== undefined) {
          changes.push(
            set.items.length === 0
              ? t('askAi.change.noItems')
              : t('askAi.change.items', { items: names.format(set.items) })
          );
        }
        return t('askAi.change.updateBin', { label, changes: values.format(changes) });
      }
      case 'moveBin':
        return 'id' in op.layer && op.layer.id === STAGING_ID
          ? t('askAi.change.stashBin', { label: name(op.bin) })
          : t('askAi.change.moveBin', { label: name(op.bin), x: n(op.x), y: n(op.y) });
      case 'stashBin':
        return t('askAi.change.stashBin', { label: name(op.bin) });
      case 'deleteBin':
        return t('askAi.change.deleteBin', { label: name(op.bin) });
      case 'addCategory':
        categories.set(`ref:${op.ref}`, op.name);
        return t('askAi.change.addCategory', { name: op.name });
      case 'addLayer':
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
