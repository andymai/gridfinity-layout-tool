// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { openDesignId } from './openDesignId';

const at = (address: string): void => window.history.replaceState(null, '', address);

describe('openDesignId', () => {
  afterEach(() => at('/'));

  it('reads the design from the address of the designer', () => {
    at('/designer?id=d-1');
    expect(openDesignId('designer')).toBe('d-1');
  });

  it.each([
    ['another tool', '/?id=d-1', 'layout'],
    ['a new design', '/designer', 'designer'],
    ['a value that is no id', '/designer?id=a.b', 'designer'],
  ])('gives none for %s', (_name, address, tool) => {
    at(address);
    expect(openDesignId(tool)).toBeUndefined();
  });
});
