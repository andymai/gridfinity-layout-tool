import { describe, expect, it } from 'vitest';
import { DELETES_MAX, formatManageItem, manageItemData } from '../contract/manageItem';
import { prepareDelete } from './deleteItems';
import type { DeletableItem } from './deleteItems';

const item = (id: string, changes: Partial<DeletableItem> = {}): DeletableItem => ({
  id,
  name: `Name ${id}`,
  size: '4×3×6',
  modified: 5,
  open: false,
  usedIn: [],
  variants: [],
  ...changes,
});

const items = {
  layout: [item('desk', { open: true }), item('garage'), item('shed')],
  design: [
    item('vice'),
    item('held', { open: true }),
    item('used', { usedIn: ['Desk', 'Garage', 'Shed', 'Attic'] }),
    item('parent', { variants: ['Tall one'] }),
  ],
};

const reasonOf = (input: object): string => {
  const prepared = prepareDelete(items, { action: 'delete', ...input });
  if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') return '';
  expect(manageItemData.safeParse(prepared.data).success).toBe(true);
  return prepared.data.reason;
};

describe('prepareDelete', () => {
  it('plans each item with the size and the time that the card shows', () => {
    const more = [{ kind: 'design', id: 'vice' }];
    expect(prepareDelete(items, { action: 'delete', kind: 'layout', id: 'garage', more })).toEqual({
      kind: 'preview',
      deletes: [
        { kind: 'layout', id: 'garage', name: 'Name garage', size: '4×3×6', modified: 5 },
        { kind: 'design', id: 'vice', name: 'Name vice', size: '4×3×6', modified: 5 },
      ],
    });
  });

  it('keeps what is open, in use or followed by a variant, and says how to go on', () => {
    expect(reasonOf({ kind: 'layout', id: 'desk' })).toContain('open another layout first');
    expect(reasonOf({ kind: 'design', id: 'held' })).toContain('open another saved design first');
    expect(reasonOf({ kind: 'design', id: 'used' })).toContain(
      'on bins in "Desk", "Garage", "Shed" and 1 more'
    );
    expect(reasonOf({ kind: 'design', id: 'parent' })).toContain(
      'first delete the variants with a card of their own'
    );
    const more = [{ kind: 'design', id: 'used' }];
    expect(reasonOf({ kind: 'layout', id: 'garage', more })).toMatch(/^more\.0: /);
  });

  it('refuses a baseplate, a name, an unknown id, a repeat and too many items', () => {
    expect(reasonOf({ kind: 'baseplate', id: 'thin' })).toContain('baseplate library');
    expect(reasonOf({ kind: 'layout', id: 'garage', name: 'X' })).toContain('no name');
    expect(reasonOf({ kind: 'layout' })).toContain('list_my_layouts');
    expect(reasonOf({ kind: 'design', id: 'garage' })).toContain('list_my_designs');
    const same = { kind: 'layout', id: 'garage' };
    expect(reasonOf({ ...same, more: [same] })).toContain('once');
    const many = Array.from({ length: DELETES_MAX }, (_, at) => ({ kind: 'layout', id: `l${at}` }));
    expect(reasonOf({ ...same, more: many })).toContain(`${DELETES_MAX - 1} at most`);
  });

  it('tells the model what is gone, what stayed and how long Undo works', () => {
    const text = formatManageItem({
      outcome: 'applied',
      action: 'delete',
      kind: 'layout',
      id: 'garage',
      name: 'Garage',
      more: [{ kind: 'design', name: 'Vice' }],
      kept: [{ kind: 'layout', name: 'Shed' }],
    });
    expect(text).toContain('deleted the layout "Garage"; the saved design "Vice"');
    expect(text).toContain('did not delete the next items');
    expect(text).toContain('the layout "Shed"');
    expect(text).toContain('until the reader closes or reloads the app');
  });
});
