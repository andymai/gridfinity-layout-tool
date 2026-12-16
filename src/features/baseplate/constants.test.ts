import { describe, it, expect } from 'vitest';
import { EXPLODE_GAP_MM } from './constants';

describe('EXPLODE_GAP_MM', () => {
  it('is 10', () => {
    expect(EXPLODE_GAP_MM).toBe(10);
  });
});
