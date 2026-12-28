// @vitest-environment node
import { beforeAll, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import { hasMeshFault } from '@/shared/generation/meshFault';
import type { BinParams } from '@/shared/types/bin';
import { exportCombinedPieces } from './combinedExport';
import { buildParams } from './__kernel-tests__/scenarioTypes';
import { getExportSplitBin, initBrepjs } from './__kernel-tests__/wasmInit';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

const lidded = (attachment: BinParams['lid']['attachment']): Partial<BinParams> => ({
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
  lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, attachment },
});

it.each<[string, Partial<BinParams>]>([
  ['a friction lid', lidded('friction')],
  ['a lid with click rails', lidded('clickRails')],
  ['a magnetic lid', lidded('magnetic')],
  ['a slide lid', lidded('slide')],
  ['a hinged lid', lidded('hinge')],
  ['removable dividers', { style: 'slotted' }],
])('finds no fault in a bin with %s, whole or split', async (_name, overrides) => {
  const params = buildParams({ width: 2, depth: 2, height: 3, ...overrides });
  const whole = await exportCombinedPieces({ params, format: 'stl' });
  const split = await getExportSplitBin()(
    params,
    [0],
    [0],
    undefined,
    undefined,
    DEFAULT_SPLIT_CONNECTOR_CONFIG
  );

  expect(whole.pieces.length).toBeGreaterThan(1);
  expect(split.pieces).toHaveLength(4);
  const faulty = [...whole.pieces, ...split.pieces].filter(({ data }) => hasMeshFault(data));
  expect(faulty.map(({ label }) => label)).toEqual([]);
});
