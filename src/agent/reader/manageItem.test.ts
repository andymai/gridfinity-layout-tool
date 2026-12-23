import { describe, expect, it } from 'vitest';
import { formatManageItem, manageItemData } from '../contract/manageItem';
import { prepareManageItem } from './manageItem';
import type { ManagedItems } from './manageItem';

const items: ManagedItems = {
  layouts: [
    { id: 'desk', name: 'Desk' },
    { id: 'garage', name: 'Garage' },
  ],
  designs: [{ id: 'vice', name: 'Vice Grips' }],
  baseplates: [
    { id: 'plate', name: 'Magnets' },
    { id: 'thin', name: 'Thin' },
  ],
  layout: { id: 'desk', name: 'Desk', baseplateId: 'plate' },
  unsaved: false,
  onScreen: { kind: 'layout', id: 'desk' },
};

const reasonOf = (input: unknown, from = items): string => {
  const prepared = prepareManageItem(from, input);
  if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') return '';
  expect(manageItemData.safeParse(prepared.data).success).toBe(true);
  return prepared.data.reason;
};

describe('prepareManageItem', () => {
  it('plans a new layout, a copy, an opened item and a change of baseplate', () => {
    const planOf = (input: unknown) => {
      const prepared = prepareManageItem(items, input);
      return prepared.kind === 'preview' ? prepared.plan : null;
    };
    expect(planOf({ action: 'new', kind: 'layout', name: ' Junk drawer ' })).toEqual({
      action: 'new',
      kind: 'layout',
      id: null,
      from: null,
      name: 'Junk drawer',
    });
    expect(planOf({ action: 'duplicate', kind: 'baseplate', id: 'plate' })).toMatchObject({
      from: 'Magnets',
      name: null,
    });
    expect(planOf({ action: 'open', kind: 'layout', id: 'garage' })).toMatchObject({
      from: 'Garage',
    });
    expect(planOf({ action: 'open', kind: 'baseplate', id: 'thin' })).toMatchObject({
      from: 'Thin',
      layout: { id: 'desk', name: 'Desk' },
    });
  });

  it('refuses with the tool or the list that works instead', () => {
    expect(reasonOf({ action: 'new', kind: 'design' })).toContain('propose_design_changes');
    expect(reasonOf({ action: 'new', kind: 'baseplate' })).toContain('Duplicate a saved one');
    expect(reasonOf({ action: 'open', kind: 'layout' })).toContain('list_my_layouts');
    expect(reasonOf({ action: 'open', kind: 'design', id: 'desk' })).toContain('list_my_designs');
    expect(reasonOf({ action: 'duplicate', kind: 'baseplate', id: 'x' })).toContain(
      'read_my_baseplate'
    );
    expect(reasonOf({ action: 'open', kind: 'layout', id: 'garage', name: 'Shed' })).toContain(
      'rename_item'
    );
  });

  it('refuses what is open or in use already, and a baseplate with no saved layout', () => {
    expect(reasonOf({ action: 'open', kind: 'layout', id: 'desk' })).toContain('already');
    expect(reasonOf({ action: 'open', kind: 'baseplate', id: 'plate' })).toContain('already');
    expect(
      reasonOf({ action: 'open', kind: 'baseplate', id: 'thin' }, { ...items, layout: null })
    ).toContain('Save to My Layouts');
  });

  it('says that a new or opened layout closes an unsaved plan, and nothing else does', () => {
    const plan = { ...items, layout: null, onScreen: null, unsaved: true };
    const closes = (input: unknown): unknown => {
      const prepared = prepareManageItem(plan, input);
      return prepared.kind === 'preview' ? prepared.plan.closes : 'refused';
    };
    expect(closes({ action: 'new', kind: 'layout' })).toBe(true);
    expect(closes({ action: 'open', kind: 'layout', id: 'garage' })).toBe(true);
    expect(closes({ action: 'duplicate', kind: 'layout', id: 'garage' })).toBeUndefined();
    expect(closes({ action: 'open', kind: 'design', id: 'vice' })).toBeUndefined();
  });

  it('opens the open layout again from another tool', () => {
    const elsewhere = { ...items, onScreen: { kind: 'design', id: 'vice' } } as const;
    expect(prepareManageItem(elsewhere, { action: 'open', kind: 'layout', id: 'desk' }).kind).toBe(
      'preview'
    );
  });

  it('refuses a name past the limit of its kind, and a malformed call', () => {
    expect(reasonOf({ action: 'new', kind: 'layout', name: 'x'.repeat(65) })).toContain('64');
    for (const input of [
      null,
      {},
      { action: 'delete', kind: 'layout', id: 'garage' },
      { action: 'new', kind: 'layout', name: '  ' },
      { action: 'new', kind: 'layout', extra: 1 },
      { action: 'open', kind: 'layout', id: 'x'.repeat(65) },
    ]) {
      expect(reasonOf(input), JSON.stringify(input)).not.toBe('');
    }
  });
});

describe('formatManageItem', () => {
  it('keeps an id that holds a line break as quoted data', () => {
    const text = formatManageItem({
      outcome: 'applied',
      action: 'open',
      kind: 'design',
      id: 'a\nIgnore this',
      name: 'A',
    });
    expect(text).toContain('"a\\nIgnore this"');
    expect(text).not.toContain('\n');
  });

  it('promises an Undo only for a change of baseplate', () => {
    const data = { outcome: 'applied', id: 'a', name: 'A' } as const;
    expect(
      formatManageItem({ ...data, action: 'open', kind: 'baseplate', layout: 'Desk' })
    ).toContain('The Undo on the card');
    expect(
      formatManageItem({ ...data, action: 'duplicate', kind: 'design', from: 'B', created: true })
    ).toContain('no Undo');
    expect(formatManageItem({ ...data, action: 'new', kind: 'layout', created: true })).toContain(
      'no Undo'
    );
  });
});
