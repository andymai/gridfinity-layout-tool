import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import type { MeshData } from '@/features/generation/bridge/types';
import { fromSplitFrame } from '@/shared/utils/cutoutSplit';
import { TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { generateToolSet, shiftCutout } from '@/shared/toolSets/generateToolSet';
import { defineScenario } from '../__kernel-tests__/scenarioTypes';
import { boundingBox, columnCrossings } from '../__kernel-tests__/meshAssertions';

/** No lip, so the mesh's top IS the fill surface the cuts are measured from. */
const FLAT = {
  ...DEFAULT_BIN_PARAMS.base,
  style: 'flat',
  solid: true,
  stackingLip: false,
} as const;

const MARGIN = 3;

const spec: ToolSetSpec = {
  family: 'combinationWrench',
  units: 'metric',
  sizes: ['8', '10', '13'],
  style: 'flat',
  clearanceMm: 0.4,
  labelSizeMm: 5,
  fingerChannel: true,
};

const hexKeys: ToolSetSpec = { ...spec, family: 'hexKey', sizes: ['2', '4', '8'] };
const sae13 = [...(TOOL_FAMILIES.hexKey.presets.sae.at(1) ?? [])];

function toolSetBin(spec: ToolSetSpec): Partial<BinParams> {
  let n = 0;
  const set = generateToolSet(spec, TOOL_FAMILIES[spec.family], {
    setId: 'set',
    idFor: () => `c${n++}`,
    names: { pocket: (s) => `${s} mm`, channel: 'Channel' },
  });
  if (!set) throw new Error('expected a tool set');
  const unit = DEFAULT_BIN_PARAMS.gridUnitMm;
  return {
    style: 'solid',
    base: FLAT,
    height: 5,
    width: Math.ceil((set.width + 2 * MARGIN + 4) / unit),
    depth: Math.ceil((set.depth + 2 * MARGIN + 4) / unit),
    cutouts: set.cutouts.map((c) => shiftCutout(c, MARGIN, MARGIN)),
  };
}

function dropAt(result: MeshData, params: BinParams, x: number, y: number): number {
  const bb = boundingBox(result.vertices);
  const innerW = bb.maxX - bb.minX - 2 * params.wallThickness;
  const innerD = bb.maxY - bb.minY - 2 * params.wallThickness;
  const crossings = columnCrossings(result, -innerW / 2 + x, -innerD / 2 + y);
  return bb.maxZ - (crossings.at(-1) ?? 0);
}

export const toolSets = [
  defineScenario('toolSets', 'a metric wrench set: box ends deeper than handles', {
    params: toolSetBin(spec),
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      const pockets = params.cutouts.filter((c) => c.shape === 'path');
      expect(pockets).toHaveLength(3);
      for (const pocket of pockets) {
        const split = pocket.split;
        if (!split) throw new Error('expected a stepped pocket');
        const a = fromSplitFrame(pocket, split.a);
        const b = fromSplitFrame(pocket, split.b);
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        // Right of a to b is side B, the box end.
        const nx = (b.y - a.y) / len;
        const ny = -(b.x - a.x) / len;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        expect(dropAt(result, params, mid.x + 3 * nx, mid.y + 3 * ny)).toBeCloseTo(
          split.cutDepth,
          0
        );
        expect(dropAt(result, params, mid.x - 12 * nx, mid.y - 12 * ny)).toBeCloseTo(
          pocket.cutDepth,
          0
        );
      }
    },
  }),
  defineScenario('toolSets', 'a metric hex key set: each L cut to its key, the channel across', {
    params: toolSetBin(hexKeys),
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      const pockets = params.cutouts.filter((c) => c.shape === 'path');
      expect(pockets.map((c) => c.cutDepth)).toEqual([2.25, 4.53, 9.09]);
      for (const pocket of pockets) {
        // The outside corner is the pocket's lowest left point, each arm a key wide.
        const half = pocket.cutDepth / 2;
        const longArm = dropAt(result, params, pocket.x + pocket.width - 3, pocket.y + half);
        const shortArm = dropAt(result, params, pocket.x + half, pocket.y + pocket.depth - 3);
        expect(longArm).toBeCloseTo(pocket.cutDepth, 0);
        expect(shortArm).toBeCloseTo(pocket.cutDepth, 0);
      }
      const channel = params.cutouts.find((c) => c.shape === 'slot');
      if (!channel) throw new Error('expected a channel');
      // In the wall between the two largest keys' long arms.
      const [, middle, outer] = pockets;
      const wallY = (outer.y + outer.cutDepth + middle.y) / 2;
      expect(dropAt(result, params, channel.x + channel.width / 2, wallY)).toBeCloseTo(
        channel.cutDepth,
        0
      );
    },
  }),
  defineScenario('toolSets', 'an SAE hex key set of 13: the tilted channel cuts every wall', {
    params: toolSetBin({ ...hexKeys, units: 'sae', sizes: sae13, labelSizeMm: 0 }),
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      const pockets = params.cutouts.filter((c) => c.shape === 'path');
      const channel = params.cutouts.find((c) => c.shape === 'slot');
      if (!channel) throw new Error('expected a channel');
      expect(Math.abs(channel.rotation)).toBeGreaterThan(10);
      const turn = (channel.rotation * Math.PI) / 180;
      const cx = channel.x + channel.width / 2;
      const cy = channel.y + channel.depth / 2;
      const straight = channel.depth / 2 - channel.width / 2;
      let walls = 0;
      for (let i = 0; i + 1 < pockets.length; i++) {
        const [inner, outer] = [pockets[i], pockets[i + 1]];
        const wallY = (outer.y + outer.cutDepth + inner.y) / 2;
        // Along the slot's axis, which leans `rotation` clockwise from +y.
        if (Math.abs((wallY - cy) / Math.cos(turn)) > straight) continue;
        const x = cx + (wallY - cy) * Math.tan(turn);
        expect(dropAt(result, params, x, wallY)).toBeCloseTo(channel.cutDepth, 0);
        walls++;
      }
      expect(walls).toBeGreaterThan(6);
    },
  }),
];
