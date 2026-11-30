import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en';
import { pocketRows } from './pocketRows';

const t = (key: string, vars?: Record<string, unknown>): string =>
  (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = vars?.[name];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  });

const pocket = {
  shape: 'rectangle',
  x: 2,
  y: 20,
  width: 10,
  depth: 8,
  rotation: 0,
  cutDepth: 5,
  label: '',
};

describe('pocketRows', () => {
  it('lists an added, a removed and a changed pocket, with each field that moves', () => {
    const rows = pocketRows(
      [
        { path: 'cutouts.n1', from: null, to: { ...pocket, label: 'Bits' } },
        { path: 'cutouts.c1', from: { ...pocket, shape: 'circle' }, to: null },
        {
          path: 'cutouts.p1',
          from: pocket,
          to: { ...pocket, x: 4.04, rotation: 90, label: 'Pliers' },
        },
      ],
      t
    );
    expect(rows.map((row) => row.text)).toEqual([
      'Add a Rectangle “Bits”, 10 × 8 mm at x 2, y 20',
      'Remove the Circle',
      'Change the Rectangle',
    ]);
    expect(rows[2].details).toEqual([
      'X position: 2 mm → 4 mm',
      'Rotation: 0° → 90°',
      'Label: "" → "Pliers"',
    ]);
  });

  it('names a shape that it does not know as it is, and skips a row with no pocket', () => {
    const rows = pocketRows(
      [
        { path: 'cutouts.z', from: null, to: { ...pocket, shape: 'blob' } },
        { path: 'cutouts.w', from: null, to: null },
      ],
      t
    );
    expect(rows.map((row) => row.text)).toEqual(['Add a blob, 10 × 8 mm at x 2, y 20']);
  });
});
