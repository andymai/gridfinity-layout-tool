import { describe, expect, it } from 'vitest';
import {
  RENAME_ITEM,
  RENAME_NAME_MAX,
  RENAMES_MAX,
  formatRenameItem,
  renameItemData,
  renameItemInput,
  renameItemsInput,
} from './renameItem';

describe('rename_item in the app', () => {
  it('takes the input of the MCP tool', () => {
    expect(RENAME_ITEM).toBe('rename_item');
    expect(
      renameItemInput.safeParse({ kind: 'layout', id: 'l1', name: ' Garage drawer ' }).data
    ).toEqual({ kind: 'layout', id: 'l1', name: 'Garage drawer' });
    expect(renameItemInput.safeParse({ kind: 'folder', id: 'f', name: 'x' }).success).toBe(false);
  });

  it('takes more items in the app form only, and as many as a card holds', () => {
    const one = { kind: 'design', id: 'd', name: 'Nuts' };
    const more = (count: number) => Array.from({ length: count }, () => one);
    expect(renameItemInput.safeParse({ ...one, more: [one] }).success).toBe(false);
    expect(renameItemsInput.safeParse({ ...one, more: more(RENAMES_MAX - 1) }).success).toBe(true);
    expect(renameItemsInput.safeParse({ ...one, more: more(RENAMES_MAX) }).success).toBe(false);
    expect(renameItemsInput.safeParse({ ...one, more: [] }).success).toBe(false);
    expect(renameItemsInput.safeParse({ ...one, more: [{ ...one, more: [] }] }).success).toBe(
      false
    );
  });

  it('tells the model each rename, and the names that the app could not save', () => {
    const text = formatRenameItem(
      renameItemData.parse({
        outcome: 'applied',
        kind: 'design',
        from: 'Bin 1',
        to: 'Screws',
        more: [{ kind: 'layout', from: 'Desk', to: 'Garage' }],
        unsaved: [{ kind: 'design', from: 'Bin 2', to: 'Nuts' }],
      })
    );
    expect(text).toContain(
      'renamed the bin design "Bin 1" to "Screws"; the layout "Desk" to "Garage".'
    );
    expect(text).toContain('restores each old name');
    expect(text).toContain(
      'or the reader stopped Apply: the bin design "Bin 2" (not renamed to "Nuts").'
    );
  });

  it('names the limit for each kind', () => {
    expect(RENAME_NAME_MAX).toEqual({ layout: 64, design: 100 });
  });

  it('tells the model both names and the card Undo after Apply', () => {
    const data = renameItemData.parse({
      outcome: 'applied',
      kind: 'design',
      from: 'Vice Grips',
      to: 'Vice Grips 5',
    });
    const text = formatRenameItem(data);
    expect(text).toContain('bin design "Vice Grips" to "Vice Grips 5"');
    expect(text).toContain('The Undo on the card');
  });

  it('takes an old name longer than the limit on new names', () => {
    const from = `Copy of ${'x'.repeat(RENAME_NAME_MAX.design)}`;
    const parsed = renameItemData.safeParse({
      outcome: 'applied',
      kind: 'design',
      from,
      to: 'Vice',
    });
    expect(parsed.success).toBe(true);
    expect(
      renameItemData.safeParse({
        outcome: 'applied',
        kind: 'design',
        from: 'Vice',
        to: 'x'.repeat(RENAME_NAME_MAX.design + 1),
      }).success
    ).toBe(false);
  });

  it('quotes the reason of a refusal', () => {
    const text = formatRenameItem({ outcome: 'refused', reason: 'No layout has the id x.' });
    expect(text).toContain('"No layout has the id x."');
    expect(text).toContain('Nothing changed.');
  });
});
