// @vitest-environment node
/**
 * What the joinery takes out of a removable divider, measured on the solids.
 * Each volume is stated against a plain piece of the same length, so the neck
 * relief that every wall tab gets is in both and needs no second formula here.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { isValid, measureVolume, unwrap } from 'brepjs';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import {
  calculateDividerLength,
  calculateDividerPieceHeight,
  calculateLapPartialSegments,
  calculateLapSnapPositions,
  calculateShortDividerLengths,
  calculateShortDividerSpans,
  calculateSlotPositions,
  dividerGrooveDepth,
  dividerSeatZ,
  getEffectiveSlotDimensions,
  getReceptacleDepth,
  getSnapScoreDepth,
  SNAP_SCORE_WIDTH,
  tabEngagement,
  wallTabEngagement,
} from '@/shared/utils/slotMath';
import { buildUniqueDividerPieces } from './dividerBuilder';
import type { LabeledDividerPiece } from './dividerBuilder';

const INNER_W = 80;
const INNER_D = 60;
const WALL_HEIGHT = 30;
const PITCH = 20;
const THICKNESS = 1.6;
const CLEARANCE = 0.25;

const on = { enabled: true, pitch: PITCH };
const off = { enabled: false, pitch: PITCH };

function slotted(slotConfig: Partial<BinParams['slotConfig']>): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    style: 'slotted',
    slotConfig: { ...DEFAULT_BIN_PARAMS.slotConfig, x: on, y: on, ...slotConfig },
    dividerPieces: {
      height: 'auto',
      thickness: THICKNESS,
      clearance: CLEARANCE,
      floorGroove: true,
    },
  };
}

const { wallThickness, base } = DEFAULT_BIN_PARAMS;
const { slotWidth, slotDepth } = getEffectiveSlotDimensions(wallThickness, THICKNESS, CLEARANCE);

/** Both axes of a bin share one height, and a single-axis bin has the same one. */
const PIECE_HEIGHT = calculateDividerPieceHeight(
  { height: 'auto' },
  WALL_HEIGHT,
  false,
  dividerSeatZ(wallThickness, base.style, dividerGrooveDepth(slotted({})))
);
const NOTCH_VOLUME = slotWidth * (PIECE_HEIGHT / 2 + CLEARANCE) * THICKNESS;

const boxVolume = (length: number): number => length * PIECE_HEIGHT * THICKNESS;

const crossingsOfX = calculateSlotPositions(INNER_W, PITCH, 0);
const crossingsOfY = calculateSlotPositions(INNER_D, PITCH, 0);

let built: LabeledDividerPiece[] = [];

function volumes(params: BinParams): { label: string; volume: number }[] {
  built = buildUniqueDividerPieces(params, INNER_W, INNER_D, WALL_HEIGHT, false);
  return built.map(({ shape, label }) => {
    expect(isValid(shape), label).toBe(true);
    return { label, volume: unwrap(measureVolume(shape)) };
  });
}

/** What the relieved necks at the two ends of a piece take from its box. */
let neckRelief = 0;

beforeAll(async () => {
  await initBrepjs();
  const [plain] = volumes(slotted({ y: off }));
  neckRelief = boxVolume(calculateDividerLength(INNER_W, slotDepth, CLEARANCE)) - plain.volume;
  release();
}, 120_000);

function release(): void {
  for (const { shape } of built) shape.delete();
  built = [];
}

afterEach(release);

describe('removable divider joinery', () => {
  it('builds a single-axis piece as a plain box with relieved tab necks', () => {
    const pieces = volumes(slotted({ x: off }));
    expect(pieces.map((piece) => piece.label)).toEqual(['divider-vertical']);
    expect(neckRelief).toBeGreaterThan(0);
    expect(neckRelief).toBeLessThan(5);
    expect(pieces[0].volume).toBeCloseTo(
      boxVolume(calculateDividerLength(INNER_D, slotDepth, CLEARANCE)) - neckRelief,
      3
    );
  });

  it('takes one notch out of a lapped piece at each crossing', () => {
    const pieces = volumes(slotted({}));
    expect(pieces.map((piece) => piece.label)).toEqual(['divider-horizontal', 'divider-vertical']);
    expect(crossingsOfX.length).toBeGreaterThan(crossingsOfY.length);

    for (const [i, [inner, crossings]] of [
      [INNER_W, crossingsOfX] as const,
      [INNER_D, crossingsOfY] as const,
    ].entries()) {
      const plain = boxVolume(calculateDividerLength(inner, slotDepth, CLEARANCE)) - neckRelief;
      expect(pieces[i].volume, pieces[i].label).toBeCloseTo(
        plain - crossings.length * NOTCH_VOLUME,
        3
      );
    }
  });

  it('grooves both faces of a long piece for its inserts, and leaves the inserts whole', () => {
    const pieces = volumes(slotted({ crossStyle: 'insert', longAxis: 'y' }));
    expect(pieces.map((piece) => piece.label)).toEqual([
      'divider-vertical',
      'divider-horizontal-compartment',
      'divider-horizontal-compartment-edge',
    ]);

    const grooveDepth = getReceptacleDepth(THICKNESS);
    const { interior, edge } = calculateShortDividerLengths(
      calculateShortDividerSpans(crossingsOfX, INNER_W, THICKNESS),
      slotDepth,
      grooveDepth,
      CLEARANCE
    );
    if (interior === null || edge === null) throw new Error('unreachable');
    const grooves = 2 * crossingsOfY.length * slotWidth * PIECE_HEIGHT * grooveDepth;

    expect(pieces[0].volume).toBeCloseTo(
      boxVolume(calculateDividerLength(INNER_D, slotDepth, CLEARANCE)) - neckRelief - grooves,
      3
    );
    const reliefMargin = 0.6;
    const shortRelief =
      (neckRelief * (tabEngagement(slotDepth, CLEARANCE) + reliefMargin)) /
      (wallTabEngagement(slotDepth, CLEARANCE) + reliefMargin);
    expect(pieces[1].volume).toBeCloseTo(boxVolume(interior), 3);
    expect(pieces[2].volume).toBeCloseTo(boxVolume(edge) - shortRelief, 3);
  });

  it('notches each length of a set at the crossings that it spans', () => {
    const pieces = volumes(slotted({ crossStyle: 'lap', partialStyle: 'lengthSet' })).filter(
      ({ label }) => label.startsWith('divider-horizontal')
    );
    const { segments } = calculateLapPartialSegments(
      crossingsOfX,
      INNER_W,
      THICKNESS,
      slotDepth,
      CLEARANCE
    );
    expect(pieces).toHaveLength(segments.length);
    for (const [i, { length, notchOffsets }] of segments.entries()) {
      expect(pieces[i].volume, pieces[i].label).toBeCloseTo(
        boxVolume(length) - neckRelief - notchOffsets.length * NOTCH_VOLUME,
        3
      );
    }
  });

  it('scores a snappable piece without cutting it through', () => {
    const [scored] = volumes(slotted({ crossStyle: 'lap', partialStyle: 'snappable' }));
    const notched =
      boxVolume(calculateDividerLength(INNER_W, slotDepth, CLEARANCE)) -
      neckRelief -
      crossingsOfX.length * NOTCH_VOLUME;
    // A score that runs into a notch takes less than its full height.
    const most =
      calculateLapSnapPositions(crossingsOfX, slotWidth).length *
      (2 * getSnapScoreDepth(THICKNESS) * SNAP_SCORE_WIDTH * PIECE_HEIGHT);
    expect(scored.volume).toBeLessThan(notched);
    expect(scored.volume).toBeGreaterThan(notched - most - 0.001);
  });
});
