import { describe, expect, it } from 'vitest';
import { err, ok } from '@/core/result';
import { interpolate } from '@/i18n/interpolate';
import en from '@/i18n/locales/en';
import type { LengthUnit } from '@/shared/utils/lengthUnit';
import { photoLengthMm, photoLengthRange, withPhotoLength } from './photoLength';

const t = (key: string, vars?: Record<string, string | number>): string =>
  interpolate(en[key] ?? key, vars);
const photo = { data: '/9j/AAAA', width: 640, height: 480 };

describe('photoLengthMm', () => {
  it.each([
    ['152,4', 'mm', 152.4],
    ['15.24', 'cm', 152.4],
    ['6', 'in', 152.4],
    ['6.1', 'in', 154.94],
  ] as const)('reads %s in %s as mm', (text, unit, mm) => {
    expect(photoLengthMm(text, unit)).toBe(mm);
  });

  it('knows an empty field from a length that no tool has', () => {
    expect(photoLengthMm(' ', 'in')).toBeUndefined();
    expect(photoLengthMm('long', 'in')).toBeNull();
    expect(photoLengthMm('152', 'in')).toBeNull();
    expect(photoLengthMm('0', 'mm')).toBeNull();
  });

  it.each(['mm', 'cm', 'in'] as const satisfies readonly LengthUnit[])(
    'takes both ends of the range that it names in %s',
    (unit) => {
      const { min, max } = photoLengthRange(unit);
      expect(photoLengthMm(min, unit)).toEqual(expect.any(Number));
      expect(photoLengthMm(max, unit)).toEqual(expect.any(Number));
    }
  );
});

describe('withPhotoLength', () => {
  it('sends mm, whatever the unit of the field', () => {
    expect(withPhotoLength('Cut a pocket.', { photo, length: '6' }, 'in', t)).toEqual(
      ok('Cut a pocket.\n\nThe longest tool in the photo is 152.4 mm long.')
    );
  });

  it('adds nothing with no length or no photo, and holds a wrong length', () => {
    expect(withPhotoLength('Q', { photo, length: '' }, 'in', t)).toEqual(ok('Q'));
    expect(withPhotoLength('Q', { photo: null, length: '6' }, 'in', t)).toEqual(ok('Q'));
    expect(withPhotoLength('Q', { photo, length: '60' }, 'in', t)).toEqual(err(null));
  });
});
