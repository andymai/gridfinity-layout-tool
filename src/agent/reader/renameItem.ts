import { RENAME_NAME_MAX, RENAMES_MAX, renameItemsInput } from '../contract/renameItem';
import type { RenameItemData, RenameKind } from '../contract/renameItem';

export interface NamedItem {
  readonly id: string;
  readonly name: string;
}

export interface NamedItems {
  readonly layouts: readonly NamedItem[];
  readonly designs: readonly NamedItem[];
}

export interface PlannedRename {
  readonly kind: RenameKind;
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

export type PreparedRename =
  | { readonly kind: 'preview'; readonly renames: readonly PlannedRename[] }
  | { readonly kind: 'refused'; readonly data: RenameItemData };

interface RenameEntry {
  readonly kind: RenameKind;
  readonly id: string;
  readonly name: string;
}

const WORDS = { layout: 'layout', design: 'bin design' } as const;
const LISTS = { layout: 'list_my_layouts', design: 'list_my_designs' } as const;

const refused = (reason: string): PreparedRename => ({
  kind: 'refused',
  data: { outcome: 'refused', reason: reason.slice(0, 400) },
});

function planOne(items: NamedItems, { kind, id, name }: RenameEntry): PlannedRename | string {
  const word = WORDS[kind];
  const item = (kind === 'layout' ? items.layouts : items.designs).find((one) => one.id === id);
  if (item === undefined) {
    return `This device holds no ${word} with the id ${JSON.stringify(id)}. Take the id from ${LISTS[kind]}.`;
  }
  if (name.length > RENAME_NAME_MAX[kind]) {
    return `A ${word} name has ${RENAME_NAME_MAX[kind]} characters at most.`;
  }
  if (name === item.name) return `The ${word} has this name already.`;
  return { kind, id, from: item.name, to: name };
}

export function prepareRename(items: NamedItems, input: unknown): PreparedRename {
  const parsed = renameItemsInput.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.issues
      .flatMap((issue) =>
        issue.code === 'unrecognized_keys'
          ? issue.keys.map((key) => [...issue.path, key].join('.'))
          : [issue.path.join('.')]
      )
      .slice(0, 4)
      .map((field) => JSON.stringify(field.slice(0, 40)));
    const named = fields.length === 0 ? '' : ` The input has a problem at ${fields.join(', ')}.`;
    return refused(
      `Give only kind (layout or design), the id of the item and a new name with one visible character or more, and in more the same for each other item, ${RENAMES_MAX - 1} at most.${named}`
    );
  }
  const { more = [], ...first } = parsed.data;
  const renames: PlannedRename[] = [];
  for (const [index, entry] of [first, ...more].entries()) {
    const at = index === 0 ? '' : `more.${index - 1}: `;
    if (renames.some((one) => one.kind === entry.kind && one.id === entry.id)) {
      return refused(`${at}An item takes one rename on a card. Give each item once.`);
    }
    const planned = planOne(items, entry);
    if (typeof planned === 'string') return refused(`${at}${planned}`);
    renames.push(planned);
  }
  return { kind: 'preview', renames };
}
