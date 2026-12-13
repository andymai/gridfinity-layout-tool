import { RENAME_NAME_MAX, renameItemInput } from '../contract/renameItem';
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
  | { readonly kind: 'preview'; readonly rename: PlannedRename }
  | { readonly kind: 'refused'; readonly data: RenameItemData };

const WORDS = { layout: 'layout', design: 'bin design' } as const;
const LISTS = { layout: 'list_my_layouts', design: 'list_my_designs' } as const;

const refused = (reason: string): PreparedRename => ({
  kind: 'refused',
  data: { outcome: 'refused', reason: reason.slice(0, 400) },
});

export function prepareRename(items: NamedItems, input: unknown): PreparedRename {
  const parsed = renameItemInput.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.issues
      .flatMap((issue) => (issue.code === 'unrecognized_keys' ? issue.keys : issue.path))
      .slice(0, 4)
      .map((field) => JSON.stringify(String(field).slice(0, 40)));
    const named = fields.length === 0 ? '' : ` The input has a problem at ${fields.join(', ')}.`;
    return refused(
      `Give only kind (layout or design), the id of the item and a new name with one visible character or more.${named}`
    );
  }
  const { kind, id, name } = parsed.data;
  const word = WORDS[kind];
  const item = (kind === 'layout' ? items.layouts : items.designs).find((one) => one.id === id);
  if (item === undefined) {
    return refused(
      `This device holds no ${word} with the id ${JSON.stringify(id)}. Take the id from ${LISTS[kind]}.`
    );
  }
  if (name.length > RENAME_NAME_MAX[kind]) {
    return refused(`A ${word} name has ${RENAME_NAME_MAX[kind]} characters at most.`);
  }
  if (name === item.name) return refused(`The ${word} has this name already.`);
  return { kind: 'preview', rename: { kind, id, from: item.name, to: name } };
}
