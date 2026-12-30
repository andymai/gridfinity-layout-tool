import { describe, expect, it } from 'vitest';
import { getStaticTranslation } from '@/i18n';
import { bedOverageText } from '@/features/baseplate/utils/bedOverageText';

const OVERAGES = [
  { label: 'A1', overWidthMm: 12, overDepthMm: 0 },
  { label: 'B1', overWidthMm: 3, overDepthMm: 79.2 },
];

describe('bedOverageText', () => {
  it('names each piece and rounds the largest overage up', () => {
    expect(bedOverageText(getStaticTranslation, OVERAGES, true)).toBe(
      'Piece A1, B1: Too large for the print bed by 80 mm.'
    );
  });

  it('gives no label for a plate in one piece', () => {
    expect(bedOverageText(getStaticTranslation, OVERAGES, false)).toBe(
      'Too large for the print bed by 80 mm.'
    );
  });
});
