import { gridUnits } from '@/core/types';
import type { FitCheckTag, ResolvedBaseplateParams } from '@/shared/types/bin';
import { planFitCheckTag } from '@/shared/generation/fitCheckTag';
import type { FitCheckBed } from '@/shared/generation/fitCheckTag';
import { GRIDFINITY } from '@/shared/constants/bin';
import type { BaseplateTiling } from '@/features/baseplate/types/tiling';
import { plainRoundingLimit } from '@/features/baseplate/utils/buildFullParams';
import {
  computeBaseplateTiling,
  pieceToBaseplateParams,
} from '@/features/baseplate/utils/splitPlanner';

export type FitCheckAxis = 'width' | 'length';

type CornerRadii = NonNullable<ResolvedBaseplateParams['cornerRadii']>;

const FIT_CHECK_MIN_CELLS = 2;

export interface FitCheckPiece {
  readonly label: string;
  /**
   * What the piece's tag and file name say: W or L for the strip, then the
   * piece's place from the left or front wall. A strip in one piece has no number.
   */
  readonly mark: string;
  readonly params: ResolvedBaseplateParams;
}

export interface FitCheckStrip {
  readonly axis: FitCheckAxis;
  readonly params: ResolvedBaseplateParams;
  readonly pieces: readonly FitCheckPiece[];
}

export interface FitCheckParts {
  readonly width: FitCheckStrip;
  readonly length: FitCheckStrip;
}

export function fitCheckAvailable(width: number, depth: number, hasPerimeter: boolean): boolean {
  return !hasPerimeter && (width >= FIT_CHECK_MIN_CELLS || depth >= FIT_CHECK_MIN_CELLS);
}

function stripCornerRadii(full: ResolvedBaseplateParams, axis: FitCheckAxis): CornerRadii {
  const base = (corner: keyof CornerRadii): number =>
    full.cornerRadii?.[corner] ?? full.cornerRadius ?? GRIDFINITY.BASEPLATE_CORNER_RADIUS;
  const limit = plainRoundingLimit(full.gridUnitMm, full.gridUnitMmY ?? full.gridUnitMm, {
    left: axis === 'width' ? full.paddingLeft : 0,
    right: axis === 'width' ? full.paddingRight : 0,
    front: axis === 'length' ? full.paddingFront : 0,
    back: axis === 'length' ? full.paddingBack : 0,
  });
  const kept = (corner: keyof CornerRadii): number => Math.min(base(corner), limit);
  return axis === 'width'
    ? { tl: 0, tr: 0, bl: kept('bl'), br: kept('br') }
    : { tl: kept('tl'), tr: 0, bl: kept('bl'), br: 0 };
}

function tagged(
  params: ResolvedBaseplateParams,
  axis: FitCheckAxis,
  text: string,
  room: { readonly intoDrawerMm: number; readonly bed?: FitCheckBed }
): ResolvedBaseplateParams {
  const along = axis === 'width';
  const pitchY = params.gridUnitMmY ?? params.gridUnitMm;
  const tag: FitCheckTag = { text, side: along ? 'back' : 'right' };
  const widthMm = params.width * params.gridUnitMm + params.paddingLeft + params.paddingRight;
  const depthMm = params.depth * pitchY + params.paddingFront + params.paddingBack;
  const [alongMm, crossMm] = along ? [widthMm, depthMm] : [depthMm, widthMm];
  const planned = planFitCheckTag(tag, { ...room, alongMm, crossMm }, params.nozzleSizeMm);
  return planned === undefined ? params : { ...params, fitCheckTag: planned };
}

function buildStrip(
  full: ResolvedBaseplateParams,
  axis: FitCheckAxis,
  fullTiling: BaseplateTiling | undefined,
  bed: FitCheckBed | undefined
): FitCheckStrip {
  const along = axis === 'width';
  const cross = Math.min(1, along ? full.depth : full.width);
  const letter = along ? 'W' : 'L';
  const intoDrawerMm = along
    ? (full.depth - cross) * (full.gridUnitMmY ?? full.gridUnitMm) +
      full.paddingFront +
      full.paddingBack
    : (full.width - cross) * full.gridUnitMm + full.paddingLeft + full.paddingRight;
  const {
    splitOverride: _splitOverride,
    stackPrint: _stackPrint,
    detachMarginConnector: _detachMarginConnector,
    ...rest
  } = full;
  const params: ResolvedBaseplateParams = {
    ...rest,
    width: along ? full.width : cross,
    depth: along ? cross : full.depth,
    paddingLeft: along ? full.paddingLeft : 0,
    paddingRight: along ? full.paddingRight : 0,
    paddingFront: along ? 0 : full.paddingFront,
    paddingBack: along ? 0 : full.paddingBack,
    detachMargins: false,
    cornerRadii: stripCornerRadii(full, axis),
  };

  const sizes = along ? fullTiling?.colSizes : fullTiling?.rowSizes;
  if (fullTiling?.isSplit !== true || sizes === undefined || sizes.length < 2) {
    return {
      axis,
      params,
      pieces: [
        { label: '', mark: letter, params: tagged(params, axis, letter, { intoDrawerMm, bed }) },
      ],
    };
  }

  const chunks = sizes.map((s) => gridUnits(s));
  const splitParams: ResolvedBaseplateParams = {
    ...params,
    splitOverride: along
      ? { cols: chunks, rows: [gridUnits(cross)] }
      : { cols: [gridUnits(cross)], rows: chunks },
  };
  const tiling = computeBaseplateTiling(splitParams, Number.MAX_SAFE_INTEGER);
  return {
    axis,
    params,
    pieces: [...tiling.pieces]
      .sort((a, b) => a.col - b.col || a.row - b.row)
      .map((piece, i) => {
        const mark = `${letter}${i + 1}`;
        // Identical pieces share a half-turned model, whose tag would face the wall.
        const pieceParams = pieceToBaseplateParams(
          { ...piece, placementRotationDeg: 0 },
          splitParams
        );
        return {
          label: piece.label,
          mark,
          params: tagged(pieceParams, axis, mark, { intoDrawerMm, bed }),
        };
      }),
  };
}

export function buildFitCheckParts(
  full: ResolvedBaseplateParams,
  fullTiling?: BaseplateTiling,
  bed?: FitCheckBed
): FitCheckParts {
  return {
    width: buildStrip(full, 'width', fullTiling, bed),
    length: buildStrip(full, 'length', fullTiling, bed),
  };
}
