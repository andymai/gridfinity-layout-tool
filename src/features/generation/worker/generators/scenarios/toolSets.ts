import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import type { MeshData } from '@/features/generation/bridge/types';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { fromSplitFrame } from '@/shared/utils/cutoutSplit';
import { familyOf, TOOL_FAMILIES } from '@/shared/toolSets/catalog';
import { generateToolSet, shiftCutout } from '@/shared/toolSets/generateToolSet';
import { defineScenario } from '../__kernel-tests__/scenarioTypes';
import {
  assertWatertight,
  boundingBox,
  columnCrossings,
  meshVolume,
} from '../__kernel-tests__/meshAssertions';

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
  const set = generateToolSet(spec, familyOf(spec), {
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

const batteries: ToolSetSpec = {
  ...spec,
  family: 'roundCell',
  sizes: [...Array.from({ length: 7 }, () => 'AAA'), 'AA', 'AA', 'AA', 'C', 'D'],
};
const inchBits = [...(TOOL_FAMILIES.drillBit.presets.sae.at(0) ?? [])];
const drillBits: ToolSetSpec = { ...spec, family: 'drillBit', units: 'sae', sizes: inchBits };

const sockets: ToolSetSpec = {
  ...spec,
  family: 'driveSocket',
  drive: '3/8',
  length: 'standard',
  sizes: ['8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19'],
};
const deep: ToolSetSpec = { ...sockets, drive: '1/2', length: 'deep', sizes: ['10', '19', '24'] };

const RASTER_MM = 0.75;

/** The separate openings in the solid at `below` mm under its top, read off the mesh alone. */
function openingsAt(result: MeshData, params: BinParams, below: number): number {
  const bb = boundingBox(result.vertices);
  const cols = Math.floor((bb.maxX - bb.minX - 2 * params.wallThickness) / RASTER_MM);
  const rows = Math.floor((bb.maxY - bb.minY - 2 * params.wallThickness) / RASTER_MM);
  const open = new Set<number>();
  for (let i = 0; i < cols * rows; i++) {
    const [x, y] = [(i % cols) * RASTER_MM + 0.01, Math.floor(i / cols) * RASTER_MM + 0.01];
    if (dropAt(result, params, x, y) > below) open.add(i);
  }
  let count = 0;
  for (const start of open) {
    count++;
    const next = [start];
    for (let i = next.pop(); i !== undefined; i = next.pop()) {
      if (!open.delete(i)) continue;
      next.push(i + cols, i - cols);
      if (i % cols > 0) next.push(i - 1);
      if (i % cols < cols - 1) next.push(i + 1);
    }
  }
  return count;
}

function expectHoles(result: MeshData, params: BinParams, count: number, depth: number): void {
  assertWatertight(result);
  expect(meshVolume(result)).toBeGreaterThan(0);
  const holes = params.cutouts.filter((c) => c.shape === 'circle').flatMap(expandCutoutArray);
  expect(holes).toHaveLength(count);
  for (const hole of holes) {
    const [x, y] = [hole.x + hole.width / 2, hole.y + hole.depth / 2];
    expect(dropAt(result, params, x, y)).toBeCloseTo(depth, 1);
  }
  expect(openingsAt(result, params, 2)).toBe(count);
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
  defineScenario('toolSets', 'a battery set: a hole for each cell, with a floor under it', {
    params: toolSetBin(batteries),
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => expectHoles(result, params, 12, 25),
  }),
  defineScenario('toolSets', 'an inch drill bit set: a hole and a size for each bit', {
    params: toolSetBin(drillBits),
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      expectHoles(result, params, inchBits.length, 20);
      expect(params.cutouts.filter((c) => c.shape === 'text')).toHaveLength(inchBits.length);
    },
  }),
  defineScenario('toolSets', 'a standard 3/8 socket set: a hole and a size for each socket', {
    params: toolSetBin(sockets),
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      expectHoles(result, params, 12, 15);
      expect(params.cutouts.filter((c) => c.shape === 'text')).toHaveLength(12);
    },
  }),
  defineScenario('toolSets', 'a socket set with measured widths: a wall around each hole', {
    params: toolSetBin({ ...sockets, diametersMm: { '9': 40, '12': 5, '15': 20.2 } }),
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => expectHoles(result, params, 12, 15),
  }),
  defineScenario('toolSets', 'a deep 1/2 socket set: deeper holes in a taller bin', {
    params: { ...toolSetBin(deep), height: 6 },
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => expectHoles(result, params, 3, 30),
  }),
];
