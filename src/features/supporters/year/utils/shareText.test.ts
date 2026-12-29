import { describe, expect, it } from 'vitest';
import { clampLines } from './shareText';

describe('clampLines', () => {
  it('caps the lines and ends the last kept one with an ellipsis', () => {
    const measure = (text: string): number => text.length * 10;
    expect(clampLines(['one', 'two', 'three'], 2, 100, measure)).toEqual(['one', 'two…']);
    expect(clampLines(['one'], 2, 100, measure)).toEqual(['one']);
    expect(clampLines(['a', 'abcdefghij', 'x'], 2, 100, measure)).toEqual(['a', 'abcdefghi…']);
    const emoji = clampLines(['a', 'abcdefgh🧰', 'x'], 2, 100, measure);
    expect(emoji[1]).toBe('abcdefgh…');
  });
});
