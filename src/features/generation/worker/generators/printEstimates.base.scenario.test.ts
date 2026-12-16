// @vitest-environment node
/** The print estimate against the volume of the exported solid, for what stands under a bin. */
import { beforeAll, describe, expect, it } from 'vitest';
import { measureVolume, unwrap } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BaseConfig, BinParams } from '@/shared/types/bin';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { clearAllCaches, getLastSolid } from './shapeCache';
import type * as BinExporterModule from './binExporter';
import type * as FeetModule from './detachableFeetOrchestrator';

let exportBin: typeof BinExporterModule.exportBin;
let buildAssembledFeetSolids: typeof FeetModule.buildAssembledFeetSolids;

beforeAll(async () => {
  await initBrepjs();
  exportBin = (await import('./binExporter')).exportBin;
  buildAssembledFeetSolids = (await import('./detachableFeetOrchestrator'))
    .buildAssembledFeetSolids;
}, 30000);

const MAX_RESIDUAL = 0.02;

const P = DEFAULT_BIN_PARAMS;
const SPREAD = { left: 21, right: 10, front: 5, back: 0, feet: false };
const WITH_FEET = { ...SPREAD, feet: true };
const TAPER = { enabled: true, profile: 'chamfer' as const, bandHeight: 12 };
const L_SHAPE: BinParams['cellMask'] = {
  cols: 4,
  rows: 4,
  cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0],
};

const on = (base: Partial<BaseConfig>, rest: Partial<BinParams> = {}): BinParams => ({
  ...P,
  width: 2,
  depth: 2,
  height: 4,
  ...rest,
  base: { ...P.base, ...base },
});

async function printedVolume(params: BinParams): Promise<number> {
  clearAllCaches();
  await exportBin(params, 'stl');
  const body = getLastSolid();
  if (!body) throw new Error('export left no solid');
  const feet = buildAssembledFeetSolids(params) ?? [];
  return [body, ...feet].reduce((sum, solid) => sum + unwrap(measureVolume(solid)), 0);
}

describe('print estimate — bases, shapes and overhangs', () => {
  const underside = { lightweight: true, lightweightMode: 'underside' } as const;
  const honeycomb = { enabled: true, pattern: 'honeycomb' } as const;
  it.each<[string, BinParams]>([
    ['a standard base', on({})],
    ['half sockets', on({ halfSockets: true })],
    ['half a foot at both ends', on({ footLatticeX: 'half' })],
    ['a fractional size', on({}, { width: 1.5, depth: 0.5 })],
    ['another pitch on each axis', on({}, { gridUnitMm: 30, gridUnitMmY: 55 })],
    ['a low-profile base', on({ lowProfile: true })],
    ['a custom shape', on({}, { cellMask: L_SHAPE })],
    ['a custom shape with a collar', on({}, { cellMask: L_SHAPE, extraWallHeightMm: 10 })],
    ['a lightweight base', on({ lightweight: true })],
    ['a lightweight base under a 0.6mm wall', on({ lightweight: true }, { wallThickness: 0.6 })],
    ['a lightweight base on half sockets', on({ lightweight: true, halfSockets: true })],
    ['a lightweight base under a custom shape', on({ lightweight: true }, { cellMask: L_SHAPE })],
    ['a lightweight base under a solid bin', on({ lightweight: true, solid: true })],
    ['an underside relief', on(underside)],
    ['an underside relief on half sockets', on({ ...underside, halfSockets: true })],
    ['a spacer', on({ lightweight: true, spacer: true })],
    ['a base alone', on({ tile: true })],
    ['a base alone without a lip', on({ tile: true, stackingLip: false })],
    ['a base alone in a custom shape', on({ tile: true }, { cellMask: L_SHAPE })],
    ['detachable feet', on({ feet: 'detachable' }, { width: 2, depth: 4 })],
    ['detachable feet in one row', on({ feet: 'detachable' }, { width: 1, depth: 4 })],
    ['low-profile detachable feet', on({ feet: 'detachable', lowProfile: true })],
    ['a floor pattern', on({}, { floorPattern: honeycomb })],
    ['a floor pattern over a relief', on(underside, { floorPattern: honeycomb })],
    ['an overhang', on({}, { overhang: SPREAD })],
    ['an overhang on feet', on({}, { overhang: WITH_FEET })],
    ['an overhang on half feet', on({ halfSockets: true }, { overhang: WITH_FEET })],
    ['an overhang over a low-profile base', on({ lowProfile: true }, { overhang: WITH_FEET })],
    [
      'a tapered overhang',
      on(
        {},
        { overhang: { ...SPREAD, taper: { ...TAPER, left: 21, right: 10, front: 5, back: 0 } } }
      ),
    ],
    ['an overhang over a base alone', on({ tile: true }, { overhang: WITH_FEET })],
    [
      'an overhang over a flat floor pattern',
      on({ style: 'flat' }, { overhang: SPREAD, floorPattern: honeycomb }),
    ],
    [
      'an overhang around raised compartments',
      on(
        {},
        {
          overhang: SPREAD,
          compartments: {
            cols: 2,
            rows: 2,
            thickness: 1.2,
            cells: [0, 1, 2, 3],
            floorRaises: [8, 8, 8, 8],
          },
        }
      ),
    ],
    [
      'an overhang around scoops',
      on({}, { overhang: SPREAD, scoop: { ...P.scoop, enabled: true } }),
    ],
    [
      'an overhang around a label tab',
      on({}, { overhang: SPREAD, label: { ...P.label, enabled: true } }),
    ],
  ])('prices %s', async (_name, params) => {
    const actual = await printedVolume(params);
    const residual = Math.abs(estimatePrint(params).volumeMm3 - actual) / actual;
    expect(residual).toBeLessThan(MAX_RESIDUAL);
  });
});
