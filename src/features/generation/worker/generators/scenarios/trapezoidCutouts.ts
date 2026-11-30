import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { defineScenario, makeCutout } from '../__kernel-tests__/scenarioTypes';
import type { ScenarioCase } from '../__kernel-tests__/scenarioTypes';

const SOLID_BASE = { ...DEFAULT_BIN_PARAMS.base, solid: true };

/** A chisel blade's pocket: 24 wide at the bottom, 12 at the top, 50 long. */
function chisel(extra: Partial<Cutout> = {}): Cutout {
  return makeCutout({
    id: 'chisel',
    shape: 'trapezoid',
    x: 20,
    y: 10,
    width: 24,
    depth: 50,
    taper: 0.5,
    cutDepth: 8,
    ...extra,
  });
}

function solid(cutouts: Cutout[]): Partial<BinParams> {
  return { style: 'solid', base: SOLID_BASE, cutouts };
}

/** A real cut carves walls into the fill, so it adds triangles over the bare block. */
const mustCut: NonNullable<ScenarioCase['compareWith']> = {
  params: solid([]),
  assert: (withCut, noCut) => expect(withCut.triangleCount).toBeGreaterThan(noCut.triangleCount),
};

export const trapezoidCutouts: ScenarioCase[] = [
  defineScenario('trapezoid cutouts', '2×2 solid with a sharp trapezoid', {
    params: solid([chisel()]),
    compareWith: mustCut,
  }),
  defineScenario('trapezoid cutouts', '2×2 solid with a rounded trapezoid, fit and chamfer', {
    params: solid([chisel({ cornerRadius: 3, clearance: 0.4, chamferWidth: 0.8 })]),
    compareWith: mustCut,
  }),
  defineScenario('trapezoid cutouts', '2×2 solid with a sharp chamfered trapezoid', {
    params: solid([chisel({ clearance: 0.4, chamferWidth: 0.8, entryProfile: 'round' })]),
    compareWith: mustCut,
  }),
  defineScenario('trapezoid cutouts', '2×2 solid with a turned trapezoid narrowing down', {
    params: solid([chisel({ x: 26, y: 14, taper: -0.4, rotation: 30, cornerRadius: 2 })]),
    compareWith: mustCut,
  }),
  defineScenario('trapezoid cutouts', '2×2 solid with a leaning trapezoid', {
    params: solid([chisel({ leanDeg: 20, chamferWidth: 0.8 })]),
    compareWith: mustCut,
  }),
  defineScenario('trapezoid cutouts', '2×2 solid with a scooped trapezoid', {
    params: solid([chisel({ cornerRadius: 2, scoopRadiusW: 2, scoopRadiusD: 2 })]),
    compareWith: mustCut,
  }),
  defineScenario('trapezoid cutouts', '2×2 solid with a trapezoid held off the floor', {
    params: solid([chisel({ depthMode: 'floor', floorMm: 3 })]),
    compareWith: mustCut,
  }),
  defineScenario('trapezoid cutouts', '2×2 solid with a trapezoid and a slot in a union', {
    params: solid([
      chisel({ groupId: 'g', groupOp: 'union', cornerRadius: 2 }),
      makeCutout({
        id: 'finger',
        shape: 'slot',
        x: 14,
        y: 14,
        width: 36,
        depth: 10,
        cutDepth: 8,
        groupId: 'g',
        groupOp: 'union',
      }),
    ]),
    compareWith: mustCut,
  }),
  defineScenario('trapezoid cutouts', '2×2 solid with a repeated trapezoid', {
    params: solid([
      chisel({
        x: 4,
        width: 14,
        cornerRadius: 1,
        array: {
          mode: 'grid',
          cols: 4,
          rows: 1,
          pitchX: 19,
          pitchY: 0,
          count: 4,
          radius: 20,
          startAngle: 0,
          rotateToCenter: false,
        },
      }),
    ]),
    compareWith: mustCut,
  }),
];
