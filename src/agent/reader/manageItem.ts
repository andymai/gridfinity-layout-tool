import { MANAGED_NAME_MAX, manageItemInput } from '../contract/manageItem';
import type { ManageAction, ManageItemData, ManagedKind } from '../contract/manageItem';
import { problemFields } from './problemFields';
import type { NamedItem } from './renameItem';

export interface ManagedItems {
  readonly layouts: readonly NamedItem[];
  readonly designs: readonly (NamedItem & { readonly notBin?: true })[];
  readonly baseplates: readonly NamedItem[];
  /** The saved layout that the app holds, also while another tool is on screen. */
  readonly layout: (NamedItem & { readonly baseplateId: string | null }) | null;
  /** A plan or a shared layout is open, which the library does not hold. */
  readonly unsaved: boolean;
  /** The item that the tool on screen shows. */
  readonly onScreen: { readonly kind: 'layout' | 'design'; readonly id: string } | null;
}

export interface PlannedItem {
  readonly action: Exclude<ManageAction, 'delete'>;
  readonly kind: ManagedKind;
  /** Null for a new layout, which has no id yet. */
  readonly id: string | null;
  /** The saved item's name. Null for a new layout. */
  readonly from: string | null;
  /** The name that the reader asked for. Null when the app names the item. */
  readonly name: string | null;
  /** The layout that takes the baseplate. */
  readonly layout?: NamedItem & { readonly baseplateId: string | null };
  /** A design of another kind, such as a tool rack. */
  readonly notBin?: true;
  /** Apply closes the open plan or shared layout, which nothing saves. */
  readonly closes?: true;
}

export type PreparedItem =
  | { readonly kind: 'preview'; readonly plan: PlannedItem }
  | { readonly kind: 'refused'; readonly data: ManageItemData };

const WORDS = { layout: 'layout', design: 'bin design', baseplate: 'baseplate' } as const;
const LISTS = {
  layout: 'list_my_layouts',
  design: 'list_my_designs',
  baseplate: 'the saved baseplates in read_my_baseplate',
} as const;
const GROUPS = { layout: 'layouts', design: 'designs', baseplate: 'baseplates' } as const;

const refused = (reason: string): PreparedItem => ({
  kind: 'refused',
  data: { outcome: 'refused', reason: reason.slice(0, 400) },
});

export function prepareManageItem(items: ManagedItems, input: unknown): PreparedItem {
  const parsed = manageItemInput.safeParse(input);
  if (!parsed.success) {
    return refused(
      `Give only action (new, duplicate, open or delete), kind (layout, design or baseplate), the id of the item for duplicate, open and delete, and a name with one visible character or more if the reader gave one.${problemFields(parsed.error)}`
    );
  }
  const { action, kind, id, name = null, more } = parsed.data;
  if (action === 'delete' || more !== undefined) {
    return refused('more goes with the action delete only. Send one card for each other action.');
  }
  const word = WORDS[kind];
  const closes = kind === 'layout' && items.unsaved ? { closes: true as const } : {};
  if (name !== null && name.length > MANAGED_NAME_MAX[kind]) {
    return refused(`A ${word} name has ${MANAGED_NAME_MAX[kind]} characters at most.`);
  }
  if (action === 'new') {
    if (kind === 'design') {
      return refused('For a new bin design, call propose_design_changes with target new.');
    }
    if (kind === 'baseplate') {
      return refused(
        'This tool starts no empty baseplate. Duplicate a saved one, or tell the reader to click New baseplate in the baseplate library.'
      );
    }
    if (id !== undefined) return refused('A new layout has no id yet. Leave id out.');
    return { kind: 'preview', plan: { action, kind, id: null, from: null, name, ...closes } };
  }
  if (id === undefined) return refused(`Give the id of the ${word}, from ${LISTS[kind]}.`);
  const listed: ManagedItems['designs'] = items[GROUPS[kind]];
  const item = listed.find((one) => one.id === id);
  if (item === undefined) {
    return refused(
      `This device holds no ${word} with the id ${JSON.stringify(id)}. Take the id from ${LISTS[kind]}.`
    );
  }
  const other = item.notBin === true ? { notBin: true as const } : {};
  const plan = { action, kind, id, from: item.name, name, ...other };
  if (action === 'duplicate') return { kind: 'preview', plan };
  if (name !== null) {
    return refused('open keeps the name of the item. Leave name out, or call rename_item.');
  }
  if (kind === 'baseplate') {
    const { layout } = items;
    if (layout === null) {
      return refused(
        'A baseplate goes with a saved layout, and none is open. The reader first opens a layout, or keeps the plan with Save to My Layouts.'
      );
    }
    if (layout.baseplateId === id) return refused('The open layout uses this baseplate already.');
    return { kind: 'preview', plan: { ...plan, layout } };
  }
  if (items.onScreen?.kind === kind && items.onScreen.id === id) {
    return refused(`This ${word} is open on screen already.`);
  }
  return { kind: 'preview', plan: { ...plan, ...closes } };
}
