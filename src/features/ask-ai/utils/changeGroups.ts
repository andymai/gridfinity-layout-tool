import type { ProposeChangesInput } from '@/agent/contract';
import type { Layout } from '@/core/types';
import type { TFunction } from '@/i18n';
import { opNames } from './changePreview';

/** What a change set does, by kind, as the card sums it up: no places, only what changes. */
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

/**
 * The set's ops grouped by kind, in this order: added bins by size, layers,
 * categories, moves, updates, the stash, deletes. `after` is the layout that
 * the set makes, for the colors of new categories; null when it does not apply.
 */
export function changeGroups(
  input: ProposeChangesInput,
  layout: Layout,
  after: Layout | null,
  t: TFunction,
  locale: string
): ChangeGroup[] {
  const on = opNames(input, layout, t, locale);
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
  const updates: { name: string; values: string }[] = [];
  const moves = new Map<string, { count: number; details: string[]; names: string[] }>();
  const named: Record<NamedKind, { count: number; names: string[] }> = {
    stash: { count: 0, names: [] },
    delete: { count: 0, names: [] },
  };
  let layers = 0;
  const known = new Set(layout.categories.map((category) => category.id));
  const colorOf = (name: string): string | null =>
    after?.categories.find((category) => !known.has(category.id) && category.name === name)
      ?.color ?? null;
  const count = (kind: NamedKind, label: string): void => {
    named[kind].count++;
    if (label) named[kind].names.push(label);
  };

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
        if (label) group.names.push(label);
        if (op.items && op.items.length > 0) {
          group.contents.push({
            name: label || t('askAi.change.aBin'),
            holds: on.items(op.items),
          });
        }
        added.set(key, group);
        break;
      }
      case 'addCategory':
        categories.push({ name: op.name, color: colorOf(op.name) });
        break;
      case 'addLayer':
        layers++;
        break;
      case 'moveBin': {
        if (on.inStash(op.layer)) {
          count('stash', on.label(op.bin));
          break;
        }
        // The map shows no layer, so a move names the layer that it goes to.
        const details = on.layered ? [t('askAi.change.layer', { layer: on.layer(op.layer) })] : [];
        const key = details.join('|');
        const group = moves.get(key) ?? { count: 0, details, names: [] };
        group.count++;
        const label = on.label(op.bin);
        if (label) group.names.push(label);
        moves.set(key, group);
        break;
      }
      case 'stashBin':
        count('stash', on.label(op.bin));
        break;
      case 'deleteBin':
        count('delete', on.label(op.bin));
        break;
      case 'updateBin':
        updates.push({ name: on.name(op.bin), values: on.values.format(on.updateValues(op)) });
        break;
      default: {
        const _exhaustive: never = op;
        return _exhaustive;
      }
    }
    on.note(op);
  }

  const groups: ChangeGroup[] = [...added.values()].map((group) => ({
    kind: 'add',
    ...group,
  }));
  if (layers > 0) groups.push({ kind: 'layer', count: layers });
  if (categories.length > 0) {
    groups.push({ kind: 'category', count: categories.length, categories });
  }
  for (const group of moves.values()) groups.push({ kind: 'move', ...group });
  if (updates.length > 0) groups.push({ kind: 'update', count: updates.length, items: updates });
  if (named.stash.count > 0) groups.push({ kind: 'stash', ...named.stash });
  if (named.delete.count > 0) groups.push({ kind: 'delete', ...named.delete });
  return groups;
}
