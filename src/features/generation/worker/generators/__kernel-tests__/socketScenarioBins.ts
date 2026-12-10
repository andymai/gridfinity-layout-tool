/**
 * Bins whose sockets the socket scenario tests compare against the fused
 * `buildBaseSocket` build: holes, half cells, half sockets, and cell masks.
 */
import { buildParams } from './scenarioTypes';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';

function base(overrides: Partial<BinParams['base']>): BinParams['base'] {
  return { ...DEFAULT_BIN_PARAMS.base, stackingLip: true, ...overrides };
}

/** 3x3 in half cells, with the top-right 1x1 unit empty. */
const L_MASK: CellMask = {
  cols: 6,
  rows: 6,
  cells: [
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 0, 0],
    ...[1, 1, 1, 1, 0, 0],
  ] as (0 | 1)[],
};

/**
 * 3x3 in half cells with one quarter of the center cell empty: the center foot
 * splits into three quarter feet while the plate cells around it keep holes.
 */
const QUARTER_MASK: CellMask = {
  cols: 6,
  rows: 6,
  cells: [
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 0, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
    ...[1, 1, 1, 1, 1, 1],
  ] as (0 | 1)[],
};

export const SOCKET_SCENARIO_BINS: ReadonlyArray<{ name: string; params: BinParams }> = [
  { name: '2x2 standard', params: buildParams({ width: 2, depth: 2, base: base({}) }) },
  {
    name: '3x3 magnet',
    params: buildParams({ width: 3, depth: 3, base: base({ style: 'magnet' }) }),
  },
  {
    name: '3x3 magnet, corner holes only',
    params: buildParams({
      width: 3,
      depth: 3,
      base: base({ style: 'magnet', cornerHolesOnly: true }),
    }),
  },
  {
    name: '2.5x2 standard, half-cell edge',
    params: buildParams({ width: 2.5, depth: 2, base: base({}) }),
  },
  {
    name: '3x3 magnet, L-shaped cellMask',
    params: buildParams({ width: 3, depth: 3, cellMask: L_MASK, base: base({ style: 'magnet' }) }),
  },
  {
    name: '3x3 magnet, half sockets',
    params: buildParams({
      width: 3,
      depth: 3,
      base: base({ style: 'magnet', halfSockets: true }),
    }),
  },
  {
    name: '3x3 chamfered magnet, half sockets',
    params: buildParams({
      width: 3,
      depth: 3,
      base: base({ style: 'magnet', halfSockets: true, magnetChamfer: true }),
    }),
  },
  {
    name: '3x3 chamfered magnet, cellMask splitting a cell into quarters',
    params: buildParams({
      width: 3,
      depth: 3,
      cellMask: QUARTER_MASK,
      base: base({ style: 'magnet', magnetChamfer: true }),
    }),
  },
];
