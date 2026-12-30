import { describe, expect, it } from 'vitest';
import { err, ok } from '@/core/result';
import { interpolate } from '@/i18n/interpolate';
import en from '@/i18n/locales/en';
import type { LengthUnit } from '@/shared/utils/lengthUnit';
import { photoLengthIn, photoLengthMm, photoLengthRange, withPhotoLength } from './photoLength';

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
    expect(photoLengthMm({ text, unit })).toBe(mm);
  });

  it('knows an empty field from a length that no tool has', () => {
    expect(photoLengthMm({ text: ' ', unit: 'in' })).toBeUndefined();
    expect(photoLengthMm({ text: 'long', unit: 'in' })).toBeNull();
    expect(photoLengthMm({ text: '152', unit: 'in' })).toBeNull();
    expect(photoLengthMm({ text: '0', unit: 'mm' })).toBeNull();
  });

  it.each(['mm', 'cm', 'in'] as const satisfies readonly LengthUnit[])(
    'takes both ends of the range that it names in %s',
    (unit) => {
      const { min, max } = photoLengthRange(unit);
      expect(photoLengthMm({ text: min, unit })).toBeGreaterThanOrEqual(1);
      expect(photoLengthMm({ text: max, unit })).toBeGreaterThan(999.99);
      expect(photoLengthMm({ text: max, unit })).toBeLessThanOrEqual(1000);
    }
  );

  it.each([
    ['1000.004', 'mm'],
    ['100.0004', 'cm'],
    ['39.3702', 'in'],
    ['0.996', 'mm'],
  ] as const)('refuses %s %s, which only rounding would bring into the range', (text, unit) => {
    expect(photoLengthMm({ text, unit })).toBeNull();
  });
});

describe('photoLengthIn', () => {
  it.each([
    ['6,5', 'in', 'in', '6,5'],
    ['6,5', 'in', 'mm', '165.1'],
    ['100', 'mm', 'in', '3.937'],
    ['long', 'in', 'mm', 'long'],
    ['', 'in', 'mm', ''],
  ] as const)('gives "%s" %s in %s as "%s"', (text, unit, shown, inShown) => {
    expect(photoLengthIn({ text, unit }, shown)).toEqual({ text: inShown, unit: shown });
  });

  it.each([
    [1, 'cm'],
    [1, 'in'],
    [1000, 'cm'],
    [1000, 'in'],
  ] as const)('keeps %s mm in the range in %s', (mm, shown) => {
    expect(photoLengthMm(photoLengthIn({ text: String(mm), unit: 'mm' }, shown))).not.toBeNull();
  });

  it.each(['0.9', '1001'])('keeps %s mm out of the range in inches', (text) => {
    expect(photoLengthMm(photoLengthIn({ text, unit: 'mm' }, 'in'))).toBeNull();
  });

  it('takes a length that rounds into the range as the field shows it', () => {
    const shown = photoLengthIn({ text: '1000.004', unit: 'mm' }, 'in');
    expect(shown.text).toBe(photoLengthRange('in').max);
    expect(photoLengthMm(shown)).toBe(1000);
  });
});

describe('withPhotoLength', () => {
  it.each([
    ['152,4', 'mm', '152.4 mm'],
    ['16.51', 'cm', '16.51 cm (165.1 mm)'],
    ['6,5', 'in', '6.5 in (165.1 mm)'],
    ['6.123', 'in', '6.123 in (155.52 mm)'],
    ['0.0394', 'in', '0.0394 in (1 mm)'],
  ] as const)('names %s %s as the reader typed it, and in mm', (text, unit, named) => {
    expect(withPhotoLength('Cut a pocket.', { photo, length: { text, unit } }, t)).toEqual(
      ok(`Cut a pocket.\n\nThe longest tool in the photo is ${named} long.`)
    );
  });

  it('adds nothing with no length or no photo, and holds a wrong length', () => {
    expect(withPhotoLength('Q', { photo, length: { text: '', unit: 'in' } }, t)).toEqual(ok('Q'));
    expect(withPhotoLength('Q', { photo: null, length: { text: '6', unit: 'in' } }, t)).toEqual(
      ok('Q')
    );
    expect(withPhotoLength('Q', { photo, length: { text: '60', unit: 'in' } }, t)).toEqual(
      err(null)
    );
  });
});
