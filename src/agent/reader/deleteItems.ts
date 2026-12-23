import { DELETES_MAX, manageItemInput } from '../contract/manageItem';
import type { ManageItemData } from '../contract/manageItem';
import { problemFields } from './problemFields';

export type DeletableKind = 'layout' | 'design';

export interface DeletableItem {
  readonly id: string;
  readonly name: string;
  /** Width × depth × height in units, or null where the item has none. */
  readonly size: string | null;
  readonly modified: number;
  readonly open: boolean;
  /** The saved layouts whose bins use this design. */
  readonly usedIn: readonly string[];
  /** The linked variants that follow this design. */
  readonly variants: readonly string[];
}

export interface PlannedDelete {
  readonly kind: DeletableKind;
  readonly id: string;
  readonly name: string;
  readonly size: string | null;
  readonly modified: number;
}

export type PreparedDelete =
  | { readonly kind: 'preview'; readonly deletes: readonly PlannedDelete[] }
  | { readonly kind: 'refused'; readonly data: ManageItemData };

const WORDS = { layout: 'layout', design: 'saved design' } as const;
const LISTS = { layout: 'list_my_layouts', design: 'list_my_designs' } as const;

const refused = (reason: string): PreparedDelete => ({
  kind: 'refused',
  data: { outcome: 'refused', reason: reason.slice(0, 400) },
});

function quoted(names: readonly string[]): string {
  const shown = names.slice(0, 3).map((name) => JSON.stringify(name.slice(0, 40)));
  return `${shown.join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
}

function problemOf(kind: DeletableKind, item: DeletableItem): string | null {
  const it = `The ${WORDS[kind]} ${quoted([item.name])}`;
  if (item.open) {
    return `${it} is open, so the app keeps it. Leave it out, or open another ${WORDS[kind]} first with the action open.`;
  }
  if (item.usedIn.length > 0) {
    return `${it} is on bins in ${quoted(item.usedIn)}, so the app keeps it. Leave it out. To delete it, first take it off those bins, or delete those layouts with a card of their own, and propose it after the reader applies that.`;
  }
  if (item.variants.length > 0) {
    return `${it} has the linked variants ${quoted(item.variants)}, which follow it. Leave it out. To delete it, first delete the variants with a card of their own, and propose it after the reader applies that.`;
  }
  return null;
}

export function prepareDelete(
  items: Readonly<Record<DeletableKind, readonly DeletableItem[]>>,
  input: unknown
): PreparedDelete {
  const parsed = manageItemInput.safeParse(input);
  if (!parsed.success) {
    return refused(
      `For a delete, give only action, kind (layout or design) and the id of the item, and in more the kind and the id of each other item, ${DELETES_MAX - 1} at most.${problemFields(parsed.error)}`
    );
  }
  const { kind, id, name, more = [] } = parsed.data;
  if (kind === 'baseplate') {
    return refused(
      'This tool deletes no baseplate. Tell the reader to delete it in the baseplate library.'
    );
  }
  if (name !== undefined) return refused('A delete takes no name. Leave name out.');
  if (id === undefined) {
    return refused(`Give the id of the ${WORDS[kind]}, from ${LISTS[kind]}.`);
  }
  const deletes: PlannedDelete[] = [];
  for (const [index, entry] of [{ kind, id }, ...more].entries()) {
    const at = index === 0 ? '' : `more.${index - 1}: `;
    if (deletes.some((one) => one.kind === entry.kind && one.id === entry.id)) {
      return refused(`${at}Give each item once.`);
    }
    const item = items[entry.kind].find((one) => one.id === entry.id);
    if (item === undefined) {
      return refused(
        `${at}This device holds no ${WORDS[entry.kind]} with the id ${JSON.stringify(entry.id)}. Take the id from ${LISTS[entry.kind]}.`
      );
    }
    const problem = problemOf(entry.kind, item);
    if (problem !== null) return refused(`${at}${problem}`);
    const { size, modified } = item;
    deletes.push({ kind: entry.kind, id: item.id, name: item.name, size, modified });
  }
  return { kind: 'preview', deletes };
}
