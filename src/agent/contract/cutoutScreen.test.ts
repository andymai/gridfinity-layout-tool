import { describe, expect, it } from 'vitest';
import { formatCheckFinding } from './checks';
import type { CheckFinding } from './checks';
import { formatReadMyCutouts, readMyCutoutsData } from './cutoutReader';
import type { ReadMyCutoutsData } from './cutoutReader';
import { cutoutScreen, formatCutoutScreen } from './cutoutScreen';

const offFloor: CheckFinding = {
  code: 'pocketOffFloor',
  severity: 'warning',
  count: 1,
  names: ['Pliers'],
};

describe('formatCutoutScreen', () => {
  it('says that the board warns of nothing', () => {
    expect(formatCutoutScreen({ findings: [], hiddenOffBoard: 0 })).toEqual([
      'What the cutout editor shows now:',
      '- The board shows no warnings for these pockets.',
    ]);
  });

  it("words each finding as /check does, and the hidden pockets in the board's count", () => {
    expect(formatCutoutScreen({ findings: [offFloor], hiddenOffBoard: 2 })).toEqual([
      'What the cutout editor shows now:',
      formatCheckFinding(offFloor),
      "- The board's count of pockets off the floor also includes 2 hidden pockets, which the print does not cut.",
    ]);
    expect(formatCutoutScreen({ findings: [], hiddenOffBoard: 1 })[1]).toBe(
      "- The board's count of pockets off the floor also includes 1 hidden pocket, which the print does not cut."
    );
  });

  it('refuses a count that is not a whole number of pockets', () => {
    expect(cutoutScreen.safeParse({ findings: [], hiddenOffBoard: -1 }).success).toBe(false);
    expect(cutoutScreen.safeParse({ findings: [], hiddenOffBoard: 0.5 }).success).toBe(false);
  });
});

describe('the pocket read with a screen', () => {
  const data = (screen?: {
    findings: CheckFinding[];
    hiddenOffBoard: number;
  }): ReadMyCutoutsData => ({
    cutouts: {
      design: 'Tool bin',
      floorMm: { width: 80, depth: 80 },
      fillMm: 20,
      shapedFloor: false,
      total: 0,
      pockets: [],
    },
    missing: null,
    ...(screen === undefined ? {} : { screen }),
  });

  it('adds what the editor shows after the pockets, only while it shows them', () => {
    const shown = data({ findings: [offFloor], hiddenOffBoard: 0 });
    expect(readMyCutoutsData.safeParse(shown).success).toBe(true);
    const text = formatReadMyCutouts(shown);
    expect(text.indexOf('The floor has no pockets.')).toBeLessThan(
      text.indexOf('What the cutout editor shows now:')
    );
    expect(text).toContain(formatCheckFinding(offFloor));
    expect(formatReadMyCutouts(data())).not.toContain('What the cutout editor shows now:');
  });
});
