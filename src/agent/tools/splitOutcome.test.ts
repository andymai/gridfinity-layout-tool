import { describe, expect, it } from 'vitest';
import { splitDefaultBaseplate } from '@/features/baseplate/domain';
import { splitOutcome } from './splitOutcome';

describe('splitOutcome', () => {
  const whole = splitDefaultBaseplate({ width: 5, depth: 5 }, { width: 256, depth: 256 });

  it('keeps an overhang of less than a tenth of a mm', () => {
    const over = { label: 'A1', overWidthMm: 0.04, overDepthMm: -3 };
    const outcome = splitOutcome({
      ...whole,
      bedOverages: [over],
    });
    expect(outcome.data.outcome).toBe('no-fit');
    expect(outcome.data.overBed).toEqual([{ label: 'A1', overWidthMm: 0.04, overDepthMm: 0 }]);
    expect(outcome.lines).toEqual([
      'The baseplate generator found no split that fits this bed: piece A1 is 0.04 mm too wide.',
    ]);
  });

  it('names a custom split as the cause of an overhang', () => {
    const over = { label: 'A1', overWidthMm: 80, overDepthMm: 2.5 };
    const [line] = splitOutcome({ ...whole, bedOverages: [over] }, true).lines;
    expect(line).toContain('The custom split in splitOverride has pieces that do not fit this bed');
    expect(line).toContain('piece A1 is 80 mm too wide and 2.5 mm too deep');
  });

  it('gives no pieces for a plate in one piece', () => {
    expect(splitOutcome(whole)).toEqual({
      data: { outcome: 'one-piece', pieces: [], columns: 1, rows: 1, bedLoads: 1, overBed: [] },
      lines: ['It prints in one piece.'],
    });
  });
});
