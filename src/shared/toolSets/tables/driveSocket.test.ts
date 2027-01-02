import { describe, expect, it } from 'vitest';
import driveSocketTable from '@/shared/toolSets/tables/driveSocket.json';

const { drives } = driveSocketTable;

const LISTS = [
  ['1/4', 'metric', drives['1/4'].metric],
  ['1/4', 'sae', drives['1/4'].sae],
  ['3/8', 'metric', drives['3/8'].metric],
  ['3/8', 'sae', drives['3/8'].sae],
  ['1/2', 'metric', drives['1/2'].metric],
  ['1/2', 'sae', drives['1/2'].sae],
] as const;

function sizeOf(key: string): number {
  const [numerator, denominator = '1'] = key.split('/');
  return Number(numerator) / Number(denominator);
}

describe('drive socket table', () => {
  it('names its method and its sources', () => {
    expect(driveSocketTable.method).not.toBe('');
    expect(driveSocketTable.sources.length).toBeGreaterThan(0);
  });

  it.each(LISTS)('lists the %s drive %s sizes smallest first, with no repeats', (...row) => {
    const sizes = row[2].map((entry) => sizeOf(entry.key));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.every((size) => Number.isFinite(size) && size > 0)).toBe(true);
    expect(sizes).toEqual([...new Set(sizes)].sort((a, b) => a - b));
  });

  it.each(LISTS)('never narrows as the %s drive %s sizes grow', (...row) => {
    const widths = row[2].map((entry) => entry.diameterMm);
    expect(widths.every((width) => Number.isFinite(width) && width > 0)).toBe(true);
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
  });

  it('gives 20 mm for the 3/8 drive, 13 mm socket', () => {
    expect(drives['3/8'].metric.find((entry) => entry.key === '13')?.diameterMm).toBe(20);
  });
});
