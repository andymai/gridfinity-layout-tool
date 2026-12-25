// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import {
  LABEL_PLATE_HEIGHT_MM,
  LABEL_SOCKET_CLICK_POCKET_DEPTH_MM,
  LABEL_SOCKET_WALL_MM,
  effectiveLabelSocketClearance,
} from '@/shared/constants/labelPlates';
import type { BinParams } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { runScenarios } from './__kernel-tests__/scenarioRunner';
import { columnCrossings } from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { buildParams } from '@/features/generation/worker/generators/__kernel-tests__/scenarioTypes';
import { getGenerateBin } from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import { COPLANAR_OVERLAP } from '@/features/generation/worker/generators/generatorConstants';
import { labelSockets } from './scenarios/labelSockets';

runScenarios(labelSockets);

const TOLERANCE_MM = 0.01;
const PITCH_MM = 0.1;

interface SocketSides {
  readonly minX: number;
  readonly maxX: number;
  readonly leftCutMm3: number;
  readonly rightCutMm3: number;
  readonly mirroredDiffMm3: number;
  readonly sideAreaMm2: number;
}

function measureSocket(mesh: MeshData, params: BinParams): SocketSides {
  const { vertices } = mesh;
  const clearanceMm = effectiveLabelSocketClearance(
    params.nozzleSizeMm,
    params.label.plateFitOffset
  );
  const pocketD = LABEL_PLATE_HEIGHT_MM + clearanceMm;
  const innerW = params.width * params.gridUnitMm - 0.5 - 2 * params.wallThickness;
  const innerD = params.depth * params.gridUnitMm - 0.5 - 2 * params.wallThickness;
  const yFar = innerD / 2 - LABEL_SOCKET_WALL_MM;
  const yNear = yFar - pocketD;

  let maxZ = -Infinity;
  for (let i = 2; i < vertices.length; i += 3) maxZ = Math.max(maxZ, vertices[i]);
  const shelfTopZ = maxZ - COPLANAR_OVERLAP;
  const floorZ = shelfTopZ - LABEL_SOCKET_CLICK_POCKET_DEPTH_MM;

  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < vertices.length; i += 3) {
    const x = vertices[i];
    const y = vertices[i + 1];
    const z = vertices[i + 2];
    if (y < yNear - 0.05 || y > yFar + 0.05) continue;
    if (z < floorZ - 0.01 || z > shelfTopZ - 0.05) continue;
    if (Math.abs(x) > innerW / 2 - 0.05) continue;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }

  let leftCutMm3 = 0;
  let rightCutMm3 = 0;
  let mirroredDiffMm3 = 0;
  let columns = 0;
  for (let x = PITCH_MM / 2; x < innerW / 2; x += PITCH_MM) {
    for (let y = yNear - 0.5 + PITCH_MM / 2; y < yFar + 0.5; y += PITCH_MM) {
      columns++;
      const cutAt = (px: number): number => {
        const top = columnCrossings(mesh, px, y).at(-1) ?? shelfTopZ;
        return Math.max(0, shelfTopZ - top);
      };
      const left = cutAt(-x);
      const right = cutAt(x);
      leftCutMm3 += left * PITCH_MM * PITCH_MM;
      rightCutMm3 += right * PITCH_MM * PITCH_MM;
      mirroredDiffMm3 += Math.abs(left - right) * PITCH_MM * PITCH_MM;
    }
  }
  return {
    minX,
    maxX,
    leftCutMm3,
    rightCutMm3,
    mirroredDiffMm3,
    sideAreaMm2: columns * PITCH_MM * PITCH_MM,
  };
}

describe('label sockets symmetry', () => {
  it('swappable label socket is symmetric left to right', () => {
    const generateBin = getGenerateBin();
    for (const width of [1, 2]) {
      for (const forExport of [false, true]) {
        const label = `${width}x1 ${forExport ? 'export' : 'draft'}`;
        const params = buildParams({
          width,
          depth: 1,
          height: 5,
          base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: false },
          label: {
            ...DEFAULT_BIN_PARAMS.label,
            enabled: true,
            mode: 'socket',
            depth: 14,
            alignment: 'center',
          },
        });
        const sides = measureSocket(generateBin(params, undefined, forExport), params);

        expect(sides.maxX - sides.minX, label).toBeGreaterThan(30);
        expect(Math.abs(sides.minX + sides.maxX), label).toBeLessThanOrEqual(TOLERANCE_MM);
        expect(sides.leftCutMm3, label).toBeGreaterThan(0);
        expect(
          Math.abs(sides.leftCutMm3 - sides.rightCutMm3) / sides.sideAreaMm2,
          label
        ).toBeLessThanOrEqual(TOLERANCE_MM);
        expect(sides.mirroredDiffMm3 / sides.sideAreaMm2, label).toBeLessThanOrEqual(TOLERANCE_MM);
      }
    }
  });
});
