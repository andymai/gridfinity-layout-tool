import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { defineScenario, makeCutout } from '../__kernel-tests__/scenarioTypes';
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';

const SOLID_BASE = { ...DEFAULT_BIN_PARAMS.base, solid: true };

const mustCut: NonNullable<ScenarioCase['compareWith']> = {
  params: { style: 'solid', base: SOLID_BASE, cutouts: [] },
  assert: (withCut, noCut) => expect(withCut.triangleCount).toBeGreaterThan(noCut.triangleCount),
};

const scooped = { shape: 'rectangle', chamferWidth: 1.5, scoopRadius: 2 } as const;
const TAPER_SIDES = { left: 4, right: 4, front: 4, back: 4 };

/**
 * Pockets in a corner of the interior, which is round. Each tool is trimmed to
 * the corner before its scoop, so the scoop follows the curve: a trim after the
 * scoop cuts its corner patch, and the export mesh drops a strip of that patch.
 */
export const cutoutCorners: ScenarioCase[] = [
  defineScenario('cutout corners', 'chamfered + scooped rectangle in a 0.8mm corner', {
    params: {
      style: 'solid',
      base: SOLID_BASE,
      wallThickness: 0.8,
      cutouts: [makeCutout({ ...scooped, width: 22, depth: 16 })],
    },
    compareWith: mustCut,
  }),
  // The first copy sits in the corner, so it builds apart from the shared master.
  defineScenario('cutout corners', 'chamfered + scooped array in a corner', {
    params: {
      style: 'solid',
      base: SOLID_BASE,
      cutouts: [
        makeCutout({
          ...scooped,
          width: 12,
          depth: 12,
          array: {
            mode: 'grid',
            cols: 2,
            rows: 2,
            pitchX: 20,
            pitchY: 20,
            count: 0,
            radius: 0,
            startAngle: 0,
            rotateToCenter: false,
          },
        }),
      ],
    },
    compareWith: mustCut,
  }),
  // A scoop's corner patch tilts with the lean, so this tool is trimmed after it.
  defineScenario('cutout corners', 'scooped pocket that leans into a 0.8mm corner', {
    params: {
      style: 'solid',
      base: SOLID_BASE,
      wallThickness: 0.8,
      height: 6,
      cutouts: [makeCutout({ ...scooped, y: 12, width: 8, depth: 8, cutDepth: 20, leanDeg: -45 })],
    },
    compareWith: mustCut,
  }),
  defineScenario('cutout corners', 'chamfered pocket in a shallow pocket in a 0.8mm corner', {
    params: {
      style: 'solid',
      base: SOLID_BASE,
      wallThickness: 0.8,
      cutouts: [
        makeCutout({ id: 'shallow', width: 20, depth: 20, cutDepth: 3 }),
        makeCutout({ id: 'deep', width: 10, depth: 10, cutDepth: 8, chamferWidth: 1.5 }),
      ],
    },
    compareWith: mustCut,
  }),
  defineScenario('cutout corners', 'round entry in a shallow pocket in a 0.8mm corner', {
    params: {
      style: 'solid',
      base: SOLID_BASE,
      wallThickness: 0.8,
      cutouts: [
        makeCutout({ id: 'shallow', width: 20, depth: 20, cutDepth: 3 }),
        makeCutout({
          id: 'deep',
          width: 10,
          depth: 10,
          cutDepth: 8,
          chamferWidth: 1.5,
          entryProfile: 'round',
        }),
      ],
    },
    compareWith: mustCut,
  }),
  // The small member caps its own scoop below the group's, and the group still trims first.
  defineScenario(
    'cutout corners',
    'chamfered + scooped group with a small member in a 0.8mm corner',
    {
      params: {
        style: 'solid',
        base: SOLID_BASE,
        wallThickness: 0.8,
        cutouts: [
          makeCutout({ ...scooped, scoopRadius: 4, id: 'a', groupId: 'g', width: 22, depth: 16 }),
          makeCutout({
            ...scooped,
            scoopRadius: 4,
            id: 'b',
            groupId: 'g',
            x: 8,
            y: 5,
            width: 6,
            depth: 6,
          }),
        ],
      },
      compareWith: mustCut,
    }
  ),
  // Above its band, a tapered cavity has the same round corners, so the tool is trimmed first there too.
  defineScenario('cutout corners', 'chamfered + scooped rectangle in a tapered 0.8mm corner', {
    params: {
      style: 'solid',
      base: SOLID_BASE,
      wallThickness: 0.8,
      overhang: {
        ...TAPER_SIDES,
        taper: { enabled: true, profile: 'chamfer', bandHeight: 8, ...TAPER_SIDES },
      },
      cutouts: [makeCutout({ ...scooped, width: 22, depth: 16 })],
    },
    compareWith: mustCut,
  }),
  // The front wall stays flat in the corner, as it does in the middle of the bin.
  defineScenario('cutout corners', 'W-only scoop in a 0.8mm corner', {
    params: {
      style: 'solid',
      base: SOLID_BASE,
      wallThickness: 0.8,
      cutouts: [
        makeCutout({ shape: 'rectangle', width: 22, depth: 16, scoopRadiusW: 3, scoopRadiusD: 0 }),
      ],
    },
    compareWith: mustCut,
  }),
  defineScenario('cutout corners', 'scoop with its front wall off in a 0.8mm corner', {
    params: {
      style: 'solid',
      base: SOLID_BASE,
      wallThickness: 0.8,
      cutouts: [
        makeCutout({
          shape: 'rectangle',
          width: 22,
          depth: 16,
          scoopRadiusW: 2,
          scoopRadiusD: 2,
          scoopEdges: { left: true, right: true, front: false, back: true },
        }),
      ],
    },
    compareWith: mustCut,
  }),
];
