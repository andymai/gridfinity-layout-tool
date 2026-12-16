import { describe, it, expect } from 'vitest';
import { gridUnits, mm } from '@/core/types';
import { plateScrewPadMm, type PlateLayout } from './layoutGenerationInput';

describe('plateScrewPadMm', () => {
  const stored = {
    magnetHoles: false,
    magnetDiameter: mm(6.5),
    magnetDepth: mm(2),
    paddingLeft: mm(0),
    paddingRight: mm(0),
    paddingFront: mm(0),
    paddingBack: mm(0),
    screwHoles: { enabled: true, diameter: mm(3.4), headStyle: 'countersink' as const },
  };
  const layout: PlateLayout = {
    drawer: { width: gridUnits(5), depth: gridUnits(5) },
    gridUnitMm: mm(42),
    printBedSize: mm(256),
    baseplateParams: stored,
  };

  it('reports the pad the generation path resolves for the layout', () => {
    expect(plateScrewPadMm(layout, 0.4)).toBeCloseTo(3.1, 6);
  });

  it('decides against the layout low-profile override', () => {
    const m3Flat = { ...stored, screwHoles: { ...stored.screwHoles, headDiameter: mm(6) } };
    expect(plateScrewPadMm({ ...layout, baseplateParams: m3Flat }, 0.4, true)).toBe(0);
  });

  it('is zero without screws', () => {
    expect(
      plateScrewPadMm({ ...layout, baseplateParams: { ...stored, screwHoles: undefined } }, 0.4)
    ).toBe(0);
  });
});
