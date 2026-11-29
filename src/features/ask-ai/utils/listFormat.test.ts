import { describe, expect, it } from 'vitest';
import { startOfSentence, unitList } from './listFormat';

describe('listFormat', () => {
  it('separates the items of a short list in every language, Chinese too', () => {
    expect(unitList('en').format(['a', 'b', 'c'])).toBe('a, b, c');
    expect(unitList('zh-CN').format(['甲', '乙', '丙'])).toMatch(/甲、乙.丙/);
  });

  it('starts a sentence in capitals, but not in Georgian', () => {
    expect(startOfSentence('searched the docs', 'en')).toBe('Searched the docs');
    expect(startOfSentence('ძიება', 'ka')).toBe('ძიება');
  });
});
