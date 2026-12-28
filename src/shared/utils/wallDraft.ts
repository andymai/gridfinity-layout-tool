import type { OverhangConfig, WallTaperSides } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';

const SIDES = ['left', 'right', 'front', 'back'] as const;
const NO_LEAN: WallTaperSides = { left: 0, right: 0, front: 0, back: 0 };
const DEG = Math.PI / 180;

export interface DraftWallInputs {
  readonly height: number;
  readonly heightUnitMm: number;
  readonly base: Pick<BinParams['base'], 'style' | 'tile' | 'lowProfile'>;
  readonly extraWallHeightMm?: number;
}
type DraftInputs = DraftWallInputs & { readonly overhang?: OverhangConfig };

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * The outer wall a taper spans, as the worker's `boxWallHeight` builds it:
 * `wallHeight + collarHeight` in `createInitialContext`. A draft is only the
 * angle it claims when its flare is taken over this same height.
 */
export function taperWallHeightMm(params: DraftWallInputs): number {
  const { base } = params;
  const totalH = params.height * params.heightUnitMm;
  const socketless = base.style === 'flat' || base.style === 'lid';
  if (base.tile === true && !socketless) return 0;
  const wall = socketless
    ? totalH
    : Math.max(totalH - socketHeightMm(base.lowProfile), DESIGNER_CONSTRAINTS.MIN_BODY_WALL_MM);
  const collar = params.extraWallHeightMm ?? 0;
  return wall + (Number.isFinite(collar) ? Math.max(0, collar) : 0);
}

export function clampDraftAngle(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return Math.min(
    Math.max(deg, DESIGNER_CONSTRAINTS.MIN_DRAFT_ANGLE),
    DESIGNER_CONSTRAINTS.MAX_DRAFT_ANGLE
  );
}

/** The steepest lean the flare cap allows over a wall of this height. */
export function maxDraftAngleDeg(wallMm: number): number {
  if (wallMm <= 0) return DESIGNER_CONSTRAINTS.MAX_DRAFT_ANGLE;
  return Math.min(
    DESIGNER_CONSTRAINTS.MAX_DRAFT_ANGLE,
    Math.atan(DESIGNER_CONSTRAINTS.MAX_TAPER / wallMm) / DEG
  );
}

/** The rim flare (mm) of each side's lean over the wall, held to the flare cap. */
export function draftFlareSides(angles: WallTaperSides, wallMm: number): WallTaperSides {
  const flare = (deg: number): number =>
    round2(
      Math.min(
        DESIGNER_CONSTRAINTS.MAX_TAPER,
        Math.max(0, wallMm) * Math.tan(clampDraftAngle(deg) * DEG)
      )
    );
  return {
    left: flare(angles.left),
    right: flare(angles.right),
    front: flare(angles.front),
    back: flare(angles.back),
  };
}

/** The leans that give these rim flares, so a chamfer switched to a draft keeps its rim. */
export function draftAnglesFromFlare(flare: WallTaperSides, wallMm: number): WallTaperSides {
  const angle = (mm: number): number =>
    wallMm > 0
      ? Math.round(clampDraftAngle(Math.atan(Math.max(0, mm) / wallMm) / DEG) * 10) / 10
      : 0;
  return {
    left: angle(flare.left),
    right: angle(flare.right),
    front: angle(flare.front),
    back: angle(flare.back),
  };
}

/**
 * Holds each stored lean to the angle range, for a design read from a file or
 * written by an assistant. Returns `params` itself when every angle is in range.
 */
export function withClampedDraftAngles<T extends DraftInputs>(params: T): T {
  const taper = params.overhang?.taper;
  const angles = taper?.angleDeg;
  if (!params.overhang || !taper || !angles) return params;
  if (SIDES.every((side) => clampDraftAngle(angles[side]) === angles[side])) return params;
  return {
    ...params,
    overhang: {
      ...params.overhang,
      taper: {
        ...taper,
        angleDeg: {
          left: clampDraftAngle(angles.left),
          right: clampDraftAngle(angles.right),
          front: clampDraftAngle(angles.front),
          back: clampDraftAngle(angles.back),
        },
      },
    },
  };
}

/**
 * Derive an enabled draft's mm flare from its angles and the wall height, and
 * move the rim overhang with it so the base overhang under it holds. Runs
 * wherever params are stored or generated, like `normalizeSlant`: the wall
 * height moves with the height, the height unit, the base and the collar.
 * Returns `params` itself when nothing changes.
 */
export function withSyncedWallDraft<T extends DraftInputs>(params: T): T {
  const overhang = params.overhang;
  const taper = overhang?.taper;
  if (!overhang || !taper || taper.profile !== 'draft' || taper.enabled === false) return params;
  // The steps below would replace a wrong flare, so that a check of the design no longer sees it.
  if (!SIDES.every((side) => Number.isFinite(taper[side]))) return params;
  const flare = draftFlareSides(taper.angleDeg ?? NO_LEAN, taperWallHeightMm(params));
  if (SIDES.every((side) => Math.abs(taper[side] - flare[side]) < 1e-9)) return params;
  const rim = (side: (typeof SIDES)[number]): number =>
    round2(Math.max(0, round2(overhang[side] - taper[side])) + flare[side]);
  return {
    ...params,
    overhang: {
      ...overhang,
      left: rim('left'),
      right: rim('right'),
      front: rim('front'),
      back: rim('back'),
      taper: { ...taper, ...flare },
    },
  };
}
