import { describe, expect, it } from 'vitest';
import { RENAMES_MAX } from '../contract/renameItem';
import { prepareRename } from './renameItem';

const items = {
  layouts: [{ id: 'garage', name: 'Workbench drawer' }],
  designs: [{ id: 'vice', name: 'Vice Grips' }],
};

describe('prepareRename', () => {
  it('names the item, its old name and its new name', () => {
    expect(prepareRename(items, { kind: 'design', id: 'vice', name: ' Vice Grips 5 ' })).toEqual({
      kind: 'preview',
      renames: [{ kind: 'design', id: 'vice', from: 'Vice Grips', to: 'Vice Grips 5' }],
    });
    expect(prepareRename(items, { kind: 'layout', id: 'garage', name: 'Garage drawer' })).toEqual({
      kind: 'preview',
      renames: [{ kind: 'layout', id: 'garage', from: 'Workbench drawer', to: 'Garage drawer' }],
    });
  });

  it('refuses an id that the device does not hold', () => {
    for (const input of [
      { kind: 'layout', id: 'vice', name: 'X' },
      { kind: 'design', id: 'garage', name: 'X' },
      { kind: 'design', id: 'gone', name: 'X' },
    ]) {
      const prepared = prepareRename(items, input);
      expect(prepared.kind, JSON.stringify(input)).toBe('refused');
      if (prepared.kind === 'refused' && prepared.data.outcome === 'refused') {
        expect(prepared.data.reason).toContain(input.id);
      }
    }
  });

  it('refuses the name that the item has already', () => {
    const prepared = prepareRename(items, {
      kind: 'layout',
      id: 'garage',
      name: 'Workbench drawer',
    });
    expect(prepared).toMatchObject({ kind: 'refused', data: { outcome: 'refused' } });
  });

  it('refuses a name over the limit of its kind', () => {
    const long = 'x'.repeat(65);
    expect(prepareRename(items, { kind: 'layout', id: 'garage', name: long }).kind).toBe('refused');
    expect(prepareRename(items, { kind: 'design', id: 'vice', name: long }).kind).toBe('preview');
    expect(prepareRename(items, { kind: 'design', id: 'vice', name: 'x'.repeat(101) }).kind).toBe(
      'refused'
    );
  });

  it('refuses malformed input', () => {
    for (const input of [
      null,
      {},
      { kind: 'folder', id: 'garage', name: 'X' },
      { kind: 'layout', id: 'garage', name: '   ' },
      { kind: 'layout', id: 'garage', name: 'X', extra: 1 },
    ]) {
      expect(prepareRename(items, input).kind, JSON.stringify(input)).toBe('refused');
    }
  });

  describe('several items on one card', () => {
    const many = {
      layouts: [{ id: 'garage', name: 'Workbench drawer' }],
      designs: Array.from({ length: RENAMES_MAX }, (_, i) => ({ id: `d${i}`, name: `Bin ${i}` })),
    };

    it('plans each rename in order, layouts and designs together', () => {
      expect(
        prepareRename(many, {
          kind: 'design',
          id: 'd0',
          name: 'Screws',
          more: [
            { kind: 'layout', id: 'garage', name: 'Garage' },
            { kind: 'design', id: 'd1', name: 'Nuts' },
          ],
        })
      ).toEqual({
        kind: 'preview',
        renames: [
          { kind: 'design', id: 'd0', from: 'Bin 0', to: 'Screws' },
          { kind: 'layout', id: 'garage', from: 'Workbench drawer', to: 'Garage' },
          { kind: 'design', id: 'd1', from: 'Bin 1', to: 'Nuts' },
        ],
      });
    });

    it('takes as many as a card holds, and refuses one more', () => {
      const more = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          kind: 'design',
          id: `d${i + 1}`,
          name: `N${i}`,
        }));
      const input = (count: number) => ({ kind: 'design', id: 'd0', name: 'N', more: more(count) });
      expect(prepareRename(many, input(RENAMES_MAX - 1))).toMatchObject({ kind: 'preview' });
      const over = { ...input(RENAMES_MAX - 1), more: [...more(RENAMES_MAX - 1), more(1)[0]] };
      expect(prepareRename(many, over)).toMatchObject({ kind: 'refused' });
    });

    it('names the entry that a refusal comes from, and renames nothing', () => {
      const prepared = prepareRename(many, {
        kind: 'design',
        id: 'd0',
        name: 'Screws',
        more: [
          { kind: 'design', id: 'd1', name: 'Nuts' },
          { kind: 'design', id: 'gone', name: 'Bolts' },
        ],
      });
      expect(prepared).toMatchObject({ kind: 'refused', data: { outcome: 'refused' } });
      if (prepared.kind === 'refused' && prepared.data.outcome === 'refused') {
        expect(prepared.data.reason).toMatch(/^more\.1: .*"gone"/);
      }
    });

    it('refuses an item that the card names twice', () => {
      const prepared = prepareRename(many, {
        kind: 'design',
        id: 'd0',
        name: 'Screws',
        more: [{ kind: 'design', id: 'd0', name: 'Nuts' }],
      });
      expect(prepared).toMatchObject({
        kind: 'refused',
        data: { reason: expect.stringContaining('more.0: An item takes one rename') },
      });
    });

    it('names the field of a malformed entry by its path', () => {
      const prepared = prepareRename(many, {
        kind: 'design',
        id: 'd0',
        name: 'Screws',
        more: [{ kind: 'design', id: 'd1', name: '  ' }],
      });
      expect(prepared).toMatchObject({
        kind: 'refused',
        data: { reason: expect.stringContaining('"more.0.name"') },
      });
    });
  });
});
