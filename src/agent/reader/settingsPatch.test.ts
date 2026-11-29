import { describe, expect, it } from 'vitest';
import { valueAt, withValueAt } from './settingsPatch';

describe('settingsPatch', () => {
  const settings = { a: 1, nested: { b: 2 }, list: [1, 2, 3] };

  it('reads and sets a dotted path as new objects, leaving the input as it was', () => {
    const next = withValueAt(settings, 'nested.b', 5);
    expect(next).toEqual({ a: 1, nested: { b: 5 }, list: [1, 2, 3] });
    expect(settings.nested.b).toBe(2);
    expect(valueAt(next, 'nested.b')).toBe(5);
    expect(withValueAt(settings, 'list.1', 9).list).toEqual([1, 9, 3]);
    expect(withValueAt(settings, 'fresh.deep', true)).toMatchObject({ fresh: { deep: true } });
  });

  it('removes a key with null', () => {
    expect(withValueAt(settings, 'a', null)).not.toHaveProperty('a');
    expect(valueAt(settings, 'missing.path')).toBeUndefined();
  });
});
