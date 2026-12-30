import { describe, expect, it } from 'vitest';
import { bedOverageValues } from '@/features/baseplate/utils/bedOverageValues';

describe('bedOverageValues', () => {
  it('names each piece and rounds the largest overage up', () => {
    expect(
      bedOverageValues([
        { label: 'A1', overWidthMm: 12, overDepthMm: 0 },
        { label: 'B1', overWidthMm: 3, overDepthMm: 79.2 },
      ])
    ).toEqual({ pieces: 'A1, B1', mm: 80 });
  });
});
