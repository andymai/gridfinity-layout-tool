import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS, MARGIN_MIN_DETACH_MM } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { buildFullParams } from '@/features/baseplate/utils/buildFullParams';
import {
  MIN_BED_ROOM_MM,
  smallestBedRoomMm,
  tightPieces,
} from '@/features/baseplate/utils/bedRoom';
import type { TightPiece } from '@/features/baseplate/utils/bedRoom';
import { computeBaseplateTiling } from '@/features/baseplate/utils/splitPlanner';

function plate(
  width: number,
  depth: number,
  stored: Partial<StoredBaseplateParams> = {}
): ResolvedBaseplateParams {
  return buildFullParams(
    { ...DEFAULT_BASEPLATE_PARAMS, ...stored },
    width,
    depth,
    42,
    'end',
    'end'
  );
}

function tight(
  params: ResolvedBaseplateParams,
  bedWidthMm = 256,
  bedDepthMm = bedWidthMm
): readonly TightPiece[] {
  const tiling = computeBaseplateTiling(params, bedWidthMm, bedDepthMm);
  return tightPieces(tiling, params, bedWidthMm, bedDepthMm);
}

describe('tightPieces', () => {
  it('leaves out a piece with exactly the minimum room', () => {
    expect(MIN_BED_ROOM_MM).toBe(1);
    expect(tight(plate(6, 4, { paddingLeft: mm(2) }))).toEqual([]);
    expect(tight(plate(6, 4, { paddingLeft: mm(0.7), paddingRight: mm(1.3) }))).toEqual([]);
  });

  it.each([
    [255, 3, 0.5],
    [256, 4, 0],
  ])('gives the room of a %d mm piece on a 256 mm bed', (_size, paddingLeft, roomMm) => {
    expect(tight(plate(6, 4, { paddingLeft: mm(paddingLeft) }))).toEqual([{ label: 'A1', roomMm }]);
  });

  it('leaves out a piece over the bed on one axis, also when the other axis is tight', () => {
    const params = plate(7, 6, {
      paddingFront: mm(3),
      splitOverride: { cols: [gridUnits(7)], rows: [gridUnits(6)] },
    });
    const tiling = computeBaseplateTiling(params, 256);
    expect(tiling.bedOverages.map((o) => o.label)).toEqual(['A1']);
    expect(tightPieces(tiling, params, 256, 256)).toEqual([]);
  });

  it('leaves out a piece that the split already calls over the bed', () => {
    const params = plate(12, 4, {
      connectorNubs: true,
      connectorStyle: 'dovetailKey',
      paddingRight: mm(3),
      splitOverride: { cols: [gridUnits(6), gridUnits(6)], rows: [gridUnits(4)] },
    });
    const tiling = computeBaseplateTiling(params, 256);
    expect(tiling.bedOverages.map((o) => o.label)).toEqual(['B1']);
    expect(tightPieces(tiling, params, 256, 256)).toEqual([]);
  });

  it('takes the tighter axis of a bed that is not square', () => {
    expect(tight(plate(5, 4, { paddingLeft: mm(39) }), 250, 210)).toEqual([
      { label: 'A1', roomMm: 0.5 },
    ]);
    expect(tight(plate(4, 5), 250, 210)).toEqual([{ label: 'A1', roomMm: 0 }]);
  });

  it('counts a tongue, but not a key or a clip', () => {
    const joined = (connectorStyle?: StoredBaseplateParams['connectorStyle']) =>
      tight(plate(12, 4, { connectorNubs: true, connectorStyle }), 254);
    const tongued = [{ label: 'B1', roomMm: 0.25 }];
    expect(joined()).toEqual(tongued);
    expect(joined('puzzle')).toEqual(tongued);
    expect(joined('dovetailKey')).toEqual([]);
    expect(joined('snapClip')).toEqual([]);
  });

  it.each([
    [252.4, ['A1']],
    [259.9, ['A1']],
    [260, []],
  ])('never notes a tongue on a detached margin, on a %d mm bed', (bedMm, overBed) => {
    const params = plate(6, 4, {
      paddingLeft: mm(MARGIN_MIN_DETACH_MM),
      detachMargins: true,
      detachMarginConnector: true,
      connectorNubs: true,
      splitOverride: { cols: [gridUnits(6)], rows: [gridUnits(4)] },
    });
    const tiling = computeBaseplateTiling(params, bedMm);
    expect(tiling.pieces[0].edges.left).toBe('marginSeam');
    expect(tiling.bedOverages.map((o) => o.label)).toEqual(overBed);
    expect(tightPieces(tiling, params, bedMm, bedMm)).toEqual([]);
  });

  it('does not warn about the normal split of a plate', () => {
    expect(tight(plate(12, 4, { connectorNubs: true }))).toEqual([]);
  });
});

describe('smallestBedRoomMm', () => {
  it('rounds the smallest room down to 0.1 mm', () => {
    expect(
      smallestBedRoomMm([
        { label: 'A1', roomMm: 0.95 },
        { label: 'B1', roomMm: 0.38 },
      ])
    ).toBe(0.3);
  });

  it('does not lose 0.1 mm to float math', () => {
    expect(smallestBedRoomMm([{ label: 'A1', roomMm: (256 - 255.4) / 2 }])).toBe(0.3);
  });
});
