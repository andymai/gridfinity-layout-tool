import { describe, expect, it } from 'vitest';
import { prepareRename } from './renameItem';

const items = {
  layouts: [{ id: 'garage', name: 'Workbench drawer' }],
  designs: [{ id: 'vice', name: 'Vice Grips' }],
};

describe('prepareRename', () => {
  it('names the item, its old name and its new name', () => {
    expect(prepareRename(items, { kind: 'design', id: 'vice', name: ' Vice Grips 5 ' })).toEqual({
      kind: 'preview',
      rename: { kind: 'design', id: 'vice', from: 'Vice Grips', to: 'Vice Grips 5' },
    });
    expect(prepareRename(items, { kind: 'layout', id: 'garage', name: 'Garage drawer' })).toEqual({
      kind: 'preview',
      rename: { kind: 'layout', id: 'garage', from: 'Workbench drawer', to: 'Garage drawer' },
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
});
