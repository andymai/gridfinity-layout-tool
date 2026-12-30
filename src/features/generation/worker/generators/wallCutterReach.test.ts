// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { buildParams } from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import type { BinParams, DividerOverride } from '@/shared/types/bin';
import { wallCutterDepthMm } from '@/shared/utils/wallCutoutPosition';
import { interiorDividerSegments } from '@/features/generation/worker/generators/compartmentDividerSegments';
import { outerCutterHalfDepth } from '@/features/generation/worker/generators/wallCutterReach';

const INNER = 100;
const THICKNESS = 2.6;
const RIGHT = { x: INNER / 2, y: 0, rotateZ: 90 };
const LEFT = { x: -INNER / 2, y: 0, rotateZ: 90 };
const FRONT = { x: 0, y: -INNER / 2, rotateZ: 0 };
const offsetForGap = (gap: number): number => INNER / 2 - gap - THICKNESS / 2;

function params(override: Partial<DividerOverride>, interior = false): BinParams {
  const defaults = buildParams({});
  return buildParams({
    compartments: {
      ...defaults.compartments,
      cols: 2,
      rows: 1,
      cells: [0, 1],
      thickness: THICKNESS,
      dividerOverrides: [
        { compartmentA: 0, compartmentB: 1, offsetStart: 0, offsetEnd: 0, ...override },
      ],
    },
    walls: { ...defaults.walls, interior: { ...defaults.walls.interior, enabled: interior } },
  });
}

const reach = (p: BinParams, position: typeof RIGHT): number =>
  outerCutterHalfDepth(p, true, position, interiorDividerSegments(p, INNER, INNER, 40));

describe('outerCutterHalfDepth', () => {
  const near = offsetForGap(5);
  const atFive = params({ offsetStart: near, offsetEnd: near });
  const full = wallCutterDepthMm(atFive, true) / 2;

  it('stops at the face of a parallel divider', () => {
    expect(full).toBeGreaterThan(5);
    expect(reach(atFive, RIGHT)).toBeCloseTo(5, 6);
  });

  it('measures from the near end of an angled divider', () => {
    const angled = reach(params({ offsetStart: near - 20, offsetEnd: near }), RIGHT);
    expect(angled).toBeCloseTo(5, 1);
  });

  it('keeps the full reach at the far wall and at a wall that the divider ends on', () => {
    expect(reach(atFive, LEFT)).toBe(full);
    expect(reach(atFive, FRONT)).toBe(full);
  });

  it('keeps the full reach while the interior toggle is on', () => {
    expect(reach(params({ offsetStart: near, offsetEnd: near }, true), RIGHT)).toBe(full);
  });

  it('still clears the stacking lip', () => {
    const touching = offsetForGap(0);
    expect(reach(params({ offsetStart: touching, offsetEnd: touching }), RIGHT)).toBeGreaterThan(
      2.6
    );
  });
});
