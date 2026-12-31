import { describe, expect, it } from 'vitest';
import { restTime } from './restTime';

describe('restTime', () => {
  it('gives the time as the language writes it', () => {
    const at = new Date(2026, 11, 30, 16, 0).getTime();
    // One word, so that no line breaks inside it.
    expect(restTime('en', at)).toBe('4:00\u00A0PM');
    expect(restTime('de', at)).toBe('16:00');
  });
});
