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
      readonly names: readonly string[];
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
      readonly kind: 'move' | 'stash' | 'delete';
      readonly count: number;
      readonly names: readonly string[];
    };

type NamedKind = 'move' | 'stash' | 'delete';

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
  const added = new Map<string, { count: number; names: string[] }>();
  const categories: { name: string; color: string | null }[] = [];
  const updates: { name: string; values: string }[] = [];
  const named: Record<NamedKind, { count: number; names: string[] }> = {
    move: { count: 0, names: [] },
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
        const group = added.get(size) ?? { count: 0, names: [] };
        group.count++;
        if (op.label?.trim()) group.names.push(op.label.trim());
        added.set(size, group);
        break;
      }
      case 'addCategory':
        categories.push({ name: op.name, color: colorOf(op.name) });
        break;
      case 'addLayer':
        layers++;
        break;
      case 'moveBin':
        count(on.inStash(op.layer) ? 'stash' : 'move', on.label(op.bin));
        break;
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

  const groups: ChangeGroup[] = [...added].map(([size, group]) => ({
    kind: 'add',
    count: group.count,
    size,
    names: group.names,
  }));
  if (layers > 0) groups.push({ kind: 'layer', count: layers });
  if (categories.length > 0) {
    groups.push({ kind: 'category', count: categories.length, categories });
  }
  if (named.move.count > 0) groups.push({ kind: 'move', ...named.move });
  if (updates.length > 0) groups.push({ kind: 'update', count: updates.length, items: updates });
  if (named.stash.count > 0) groups.push({ kind: 'stash', ...named.stash });
  if (named.delete.count > 0) groups.push({ kind: 'delete', ...named.delete });
  return groups;
}
