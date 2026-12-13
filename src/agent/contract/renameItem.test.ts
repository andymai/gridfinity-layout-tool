import { describe, expect, it } from 'vitest';
import {
  RENAME_ITEM,
  RENAME_NAME_MAX,
  formatRenameItem,
  renameItemData,
  renameItemInput,
} from './renameItem';

describe('rename_item in the app', () => {
  it('takes the input of the MCP tool', () => {
    expect(RENAME_ITEM).toBe('rename_item');
    expect(
      renameItemInput.safeParse({ kind: 'layout', id: 'l1', name: ' Garage drawer ' }).data
    ).toEqual({ kind: 'layout', id: 'l1', name: 'Garage drawer' });
    expect(renameItemInput.safeParse({ kind: 'folder', id: 'f', name: 'x' }).success).toBe(false);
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
