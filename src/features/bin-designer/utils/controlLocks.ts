import type { LockedControl } from '@/agent/contract/lockedControls';
import { isFractional } from '@/core/constants';
import type { TFunction } from '@/i18n';
import { getFeatureStatus } from '@/shared/constraints';
import type { FeatureKey } from '@/shared/constraints';
import {
  LABEL_PLATE_HEIGHT_MM,
  effectiveLabelSocketClearance,
} from '@/shared/constants/labelPlates';
import { isOk } from '@/core/result';
import { isPartialMask } from '@/shared/utils/cellMask';
import { bodyOverhangEnabled } from '@/shared/utils/bodyShape';
import { floorTextHostBlock } from '@/shared/utils/floorTextHost';
import { planKnifeRest } from '@/shared/utils/knifeRestPlan';
import type { KnifeRestPlan } from '@/shared/utils/knifeRestPlan';
import { planLabelSockets } from '@/shared/utils/labelSocketPlan';
import type { LabelSocketPlan } from '@/shared/utils/labelSocketPlan';
import { labelShelfCollarRoomMm } from '@/shared/utils/labelTabPlan';
import { lidCutoutsAllowed } from '@/shared/utils/lidCutoutPlan';
import { lipNotchBlocker } from '@/shared/utils/lipNotchPlan';
import type { LipNotchBlocker } from '@/shared/utils/lipNotchPlan';
import { pullTabUnavailableReason, resolvePullTab } from '@/shared/utils/pullTabPlan';
import { rimFilletAvailable } from '@/shared/utils/rimFillet';
import { resolveSlideGeometry, slideInputFromDims } from '@/shared/utils/slideGeometry';
import type { SlideGeometry, SlideRejection } from '@/shared/utils/slideGeometry';
import { lowFrontBlocker } from '@/shared/utils/lowFrontPlan';
import type { LowFrontBlocker } from '@/shared/utils/lowFrontPlan';
import { planLowFrontLabel } from '@/shared/utils/lowFrontLabelPlan';
import type { LowFrontLabelProblem } from '@/shared/utils/lowFrontLabelPlan';
import { resolveSlant, slantBlocker } from '@/shared/utils/slantPlan';
import type { SlantBlocker } from '@/shared/utils/slantPlan';
import { slottedHasDividers } from '@/shared/utils/slotMath';
import { planWallLabelSlots, resolveWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import type { WallLabelSlotPlan } from '@/shared/utils/wallLabelSlotPlan';
import {
  DESIGNER_CONSTRAINTS,
  fitsPatternSize,
} from '@/features/bin-designer/constants/gridfinity';
import { DEFAULT_FLOOR_PATTERN_CONFIG } from '@/features/bin-designer/types';
import type { BaseConfig, BinParams } from '@/features/bin-designer/types';
import {
  detachableFeetFitFloor,
  hasDetachableFeet,
  hasMountingMagnets,
  isEffectiveTile,
  isNestingBase,
  isSocketlessBase,
} from '@/features/bin-designer/types/base';
import type { InteriorCard } from '@/features/bin-designer/types/interior';
import { INTERIOR_CARDS } from '@/features/bin-designer/types/interior';
import { isSlideLid, lidHasFill } from '@/features/bin-designer/types/lid';
import { binDimensions, cutoutInterior } from '@/shared/utils/binDimensions';
import {
  compartmentInterior,
  dividedInterior,
  dividerConstruction,
} from '@/shared/utils/compartmentCavities';
import { divideEvenly } from '@/shared/utils/compartmentRemap';
import { getCompartmentCount } from '@/shared/utils/compartmentGrid';
import { checkLidCompatibility } from '@/shared/utils/lidCompatibility';
import type { LidCompatibilityIssue } from '@/shared/utils/lidCompatibility';
import { deriveBodyType } from '@/features/bin-designer/components/panel/BaseSection/bodyType';
import { buildBlockerReason } from '@/features/bin-designer/components/panel/LidSection/useLidSection.helpers';
import { floorPatternShutsRaisedShapes, raisedShapesFloor } from '@/shared/utils/raisedShapes';
import { validateParamsCompartments } from './validation';

/** A lock's reason as the panel shows it, or undefined when the control is live. */
type Lock = string | undefined;

/** Facts from outside the design that some locks read. */
export interface LockFacts {
  readonly nozzleSizeMm: number;
  /** The custom shape editor is open: it keeps the shape control live on a bin too large for a shape. */
  readonly shapeEditorOpen: boolean;
}

function engineLock(params: BinParams, feature: FeatureKey, t: TFunction): Lock {
  const reason = getFeatureStatus(params, feature).reason;
  return reason ? t(reason) : undefined;
}

function patternLock(params: BinParams, feature: FeatureKey, enabled: boolean, t: TFunction): Lock {
  if (!enabled && !fitsPatternSize(params.width, params.depth)) {
    return t('binDesigner.size.patternNeedsSmallBin', {
      max: DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION,
    });
  }
  return engineLock(params, feature, t);
}

// ── Base ─────────────────────────────────────────────────────────────

// Detachable feet supersede the controls that shape integral feet, which this
// mode answers its own way. A lock with a reason, not an engine rule: the
// engine's mode switches clear what they disable, so turning the feet on would
// discard a lightweight setting that turning them off would not bring back.
const FEET_SUPERSEDE = 'binDesigner.detachableFeet.supersedes';

export const magnetLock = (params: BinParams, t: TFunction): Lock =>
  engineLock(params, 'base.magnet', t);

export const screwLock = (params: BinParams, t: TFunction): Lock =>
  engineLock(params, 'base.screw', t);

export const halfSocketsLock = (params: BinParams, t: TFunction): Lock =>
  hasDetachableFeet(params.base) ? t(FEET_SUPERSEDE) : engineLock(params, 'base.halfSockets', t);

export const lightweightLock = (params: BinParams, t: TFunction): Lock =>
  hasDetachableFeet(params.base) ? t(FEET_SUPERSEDE) : engineLock(params, 'base.lightweight', t);

// The floor gate is a parameter precondition, so it is not a constraint rule:
// the engine forbids a rule that disables its own source.
export const detachableFeetLock = (params: BinParams, t: TFunction): Lock =>
  detachableFeetFitFloor(params.wallThickness)
    ? engineLock(params, 'base.detachableFeet', t)
    : t('binDesigner.detachableFeetNeedsThickerWall');

/**
 * The lead-in needs wall around the hole: a lightweight base keeps only a thin
 * pad and nesting magnets sit in bosses.
 */
export function magnetChamferLock(base: BaseConfig, t: TFunction): Lock {
  if (base.lightweight) return t('binDesigner.base.magnetChamferLightweight');
  if (isNestingBase(base)) return t('binDesigner.base.magnetChamferNesting');
  return undefined;
}

export interface FootLatticeLocks {
  readonly lockedX: boolean;
  readonly lockedY: boolean;
  /** The note under the lattice picker while an axis is locked. */
  readonly reasonKey: string | null;
}

/**
 * The foot lattice is inert on an axis in three cases:
 *  - half sockets on: uniform 0.5u feet seat at either offset. Only while the
 *    socket seats the bin: detachable feet read the lattice regardless.
 *  - custom shape: the mask is drawn on the standard grid, and the `half`
 *    lattice moves every inner boundary off it.
 *  - a fractional axis already carries a half cell, and `fractionalEdge`
 *    picks its end.
 */
export function footLatticeLocks(params: BinParams): FootLatticeLocks {
  const bothAxes =
    params.base.halfSockets && !hasDetachableFeet(params.base)
      ? 'binDesigner.footLattice.halfSocketsHint'
      : isPartialMask(params.cellMask)
        ? 'binDesigner.footLattice.customShapeHint'
        : null;
  const lockedX = bothAxes !== null || isFractional(params.width);
  const lockedY = bothAxes !== null || isFractional(params.depth);
  const reasonKey =
    bothAxes ?? (lockedX || lockedY ? 'binDesigner.footLattice.fractionalHint' : null);
  return { lockedX, lockedY, reasonKey };
}

export const floorPatternLock = (params: BinParams, t: TFunction): Lock =>
  patternLock(
    params,
    'floorPattern',
    (params.floorPattern ?? DEFAULT_FLOOR_PATTERN_CONFIG).enabled,
    t
  );

// ── Top rim ──────────────────────────────────────────────────────────

export const stackingLipLock = (params: BinParams, t: TFunction): Lock =>
  resolveSlant(params) === null ? undefined : t('binDesigner.slant.noStackingLip');

/** The rim fillet shows only on a bin with no stacking lip. */
export const rimFilletLock = (params: BinParams, t: TFunction): Lock =>
  params.base.stackingLip || (rimFilletAvailable(params) && !params.base.tile)
    ? undefined
    : t('binDesigner.base.rimFillet.unavailable');

const LIP_NOTCH_BLOCKED = {
  lid: 'binDesigner.base.lipNotches.blockedLid',
  shape: 'binDesigner.base.lipNotches.blockedShape',
  overhang: 'binDesigner.base.lipNotches.blockedOverhang',
  lattice: 'binDesigner.base.lipNotches.blockedLattice',
  size: 'binDesigner.base.lipNotches.blockedSize',
  singleCell: 'binDesigner.base.lipNotches.blockedSingleCell',
} as const satisfies Record<Exclude<LipNotchBlocker, 'noLip'>, string>;

/** With no lip there are no notches to offer, and the control does not show. */
export function lipNotchesLock(params: BinParams, t: TFunction): Lock {
  const blocker = lipNotchBlocker(params);
  return blocker === null || blocker === 'noLip' ? undefined : t(LIP_NOTCH_BLOCKED[blocker]);
}

// ── Interior ─────────────────────────────────────────────────────────

/** The parts whose geometry needs a rectangle lock on a custom shape, and point to the footprint. */
export const customShapeGate = (params: BinParams, t: TFunction): Lock =>
  isPartialMask(params.cellMask) ? t('binDesigner.shape.custom.unavailable') : undefined;

/** The cards whose geometry needs a rectangular interior; Solid cuts pockets in any outline. */
const RECTANGULAR_CARDS: ReadonlySet<InteriorCard> = new Set(['standard', 'bento', 'slotted']);

export function interiorCardLock(params: BinParams, card: InteriorCard, t: TFunction): Lock {
  if (RECTANGULAR_CARDS.has(card)) {
    const gate = customShapeGate(params, t);
    if (gate !== undefined) return gate;
  }
  if (card !== 'slotted') return undefined;
  // Slot mode uses divider slots, and angled dividers have no slot geometry.
  if ((params.compartments.dividerOverrides?.length ?? 0) > 0) {
    return t('binDesigner.angledDividers.slotIncompatible');
  }
  // Only the base can make slot mode unreachable. The solid/slotted exclusion
  // also reports here, but picking the card resolves it, so gating on it would
  // strand a Solid bin with no way back to Removable.
  const status = getFeatureStatus(params, 'style.slotted');
  return status.conflicts.includes('base.lid') && status.reason ? t(status.reason) : undefined;
}

const EVEN_SPLITS = [
  { cols: 2, rows: 1 },
  { cols: 1, rows: 2 },
] as const;

/** The first way to halve the inside that leaves both compartments large enough. */
export function firstSplit(params: BinParams): (typeof EVEN_SPLITS)[number] | undefined {
  const { thickness } = params.compartments;
  return EVEN_SPLITS.find(({ cols, rows }) => {
    const split = { ...params, compartments: divideEvenly(params.compartments, cols, rows) };
    return (
      isOk(validateParamsCompartments(params, { cols, rows, thickness })) &&
      dividerConstruction(split, compartmentInterior(split)) !== 'none'
    );
  });
}

/** Why an undivided bin can't be divided. */
export function firstDividerLock(params: BinParams, t: TFunction): Lock {
  const barred = engineLock(params, 'compartments', t);
  if (barred !== undefined || firstSplit(params)) return barred;
  return t('binDesigner.settingsSync.compartmentsTooSmall');
}

export const cutoutsLock = (params: BinParams, t: TFunction): Lock =>
  engineLock(params, 'cutouts', t);

export function raisedShapesLock(params: BinParams, t: TFunction): Lock {
  if (!raisedShapesFloor(params)) return t('binDesigner.raisedShapes.noFloor');
  if (floorPatternShutsRaisedShapes(params)) {
    return t('binDesigner.floorPatternDisablesRaisedShapes');
  }
  return engineLock(params, 'raisedShapes', t);
}

// ── Label tabs and walls ─────────────────────────────────────────────

/**
 * The cavity is too shallow for a label tab. The physical wall height, not the
 * unit count, so a custom height unit or a flat bin reads right. The collar
 * room counts, because turning tabs on marks the label to follow it. Not an
 * engine rule: a rule's source is a feature, and height is a dimension.
 */
export const labelTabsTooShort = (params: BinParams): boolean =>
  binDimensions(params).wallHeight + labelShelfCollarRoomMm(params) <=
  DESIGNER_CONSTRAINTS.MIN_LABEL_TAB_HEIGHT;

export const labelTabsLock = (params: BinParams, t: TFunction): Lock =>
  labelTabsTooShort(params)
    ? t('binDesigner.labelTabsUnavailableMinHeight')
    : engineLock(params, 'label', t);

/** The worker's socket plan, nozzle-scaled as its cut is, so the picker never disagrees with the print. */
export function labelSocketPlan(params: BinParams, nozzleSizeMm: number): LabelSocketPlan {
  const clearanceMm = effectiveLabelSocketClearance(nozzleSizeMm, params.label.plateFitOffset);
  return planLabelSockets(
    params.compartments,
    dividedInterior(params),
    clearanceMm,
    params.label.width
  );
}

/** Sockets come only in standard plate widths, so with no plate that fits anywhere the mode locks. */
export const labelSocketLockFrom = (plan: LabelSocketPlan, t: TFunction): Lock =>
  plan.anyFits ? undefined : t('binDesigner.tabMode.socketTooNarrow');

export const wallPatternLock = (params: BinParams, t: TFunction): Lock =>
  patternLock(params, 'wallPattern', params.wallPattern.enabled, t);

export function dividerPatternLock(params: BinParams, t: TFunction): Lock {
  // Solid first: `base.solid` and `style === 'solid'` move together, so a solid
  // bin would otherwise read the slotted copy.
  if (params.style === 'solid' || params.base.solid) {
    return t('binDesigner.walls.pattern.dividers.notSolid');
  }
  if (isPartialMask(params.cellMask)) return t('binDesigner.walls.pattern.dividers.notPolygon');
  // Slotted bins pattern their removable pieces, so the gate is whether any slots exist.
  if (params.style === 'slotted') {
    const slots = params.dividerPieces.thickness > 0 && slottedHasDividers(params.slotConfig);
    return slots ? undefined : t('binDesigner.walls.pattern.dividers.noSlots');
  }
  // Zero thickness leaves no wall between compartments, and the worker refuses it too.
  if (getCompartmentCount(params.compartments) <= 1 || params.compartments.thickness <= 0) {
    return t('binDesigner.walls.pattern.dividers.noDividers');
  }
  return undefined;
}

/** Planned as if on, so the refusals that lock the toggle are known before the user reaches for it. */
export function wallLabelSlotProbe(params: BinParams, nozzleSizeMm: number): WallLabelSlotPlan {
  const collarMm = params.base.tile === true ? 0 : Math.max(0, params.extraWallHeightMm ?? 0);
  return planWallLabelSlots(
    { ...params, wallLabelSlots: { ...resolveWallLabelSlots(params), enabled: true } },
    {
      wallHeightMm: binDimensions(params).wallHeight + collarMm,
      gridUnitMmX: params.gridUnitMm,
      gridUnitMmY: params.gridUnitMmY ?? params.gridUnitMm,
    },
    effectiveLabelSocketClearance(nozzleSizeMm, params.label.plateFitOffset)
  );
}

export function wallLabelSlotsLockFrom(plan: WallLabelSlotPlan, t: TFunction): Lock {
  switch (plan.refusal) {
    case 'polygon':
      return t('binDesigner.walls.labelSlots.disabledPolygon');
    case 'overhang':
      return t('binDesigner.walls.labelSlots.disabledOverhang');
    case 'tooShort':
      return t('binDesigner.walls.labelSlots.disabledTooShort', {
        height: LABEL_PLATE_HEIGHT_MM,
      });
    case 'cellTooNarrow':
    case null:
      return undefined;
  }
}

// ── Text ─────────────────────────────────────────────────────────────

/** Mirrors the worker gate in `wallTextLayout.ts`: only a custom shape skips wall text. */
export const wallTextLock = (params: BinParams, t: TFunction): Lock =>
  isPartialMask(params.cellMask) ? t('binDesigner.walls.text.disabledPolygon') : undefined;

/** Gated on `stackableTop`, as the worker's `resolveLidInputs` is: the lip-only flag can outlive a stack top. */
export function lidTextLock(params: BinParams, t: TFunction): Lock {
  const lid = params.lid;
  if (lid.stackableTop && !lid.stackLipOnly) return t('binDesigner.lid.text.disabledStackable');
  return isPartialMask(params.cellMask) ? t('binDesigner.lid.text.disabledPolygon') : undefined;
}

export function floorTextLock(params: BinParams, t: TFunction): Lock {
  switch (floorTextHostBlock(params)) {
    case 'polygon':
      return t('binDesigner.walls.text.disabledPolygon');
    case 'host':
      return t('binDesigner.floor.text.disabled');
    case null:
      return undefined;
  }
}

// ── Sections the engine alone gates ──────────────────────────────────

export const scoopLock = (params: BinParams, t: TFunction): Lock => engineLock(params, 'scoop', t);
export const handlesLock = (params: BinParams, t: TFunction): Lock =>
  engineLock(params, 'handles', t);
export const wallCutoutsLock = (params: BinParams, t: TFunction): Lock =>
  engineLock(params, 'wallCutouts', t);
const OUTER_WALLS = ['front', 'back', 'left', 'right'] as const;

/** Open side acts on the outer walls that are picked. */
export const openSideLock = ({ walls }: Pick<BinParams, 'walls'>, t: TFunction): Lock =>
  OUTER_WALLS.some((side) => walls[side].enabled)
    ? undefined
    : t('binDesigner.wallCutouts.openSideNeedsWall');
export const interiorFilletLock = (params: BinParams, t: TFunction): Lock =>
  engineLock(params, 'interiorFillet', t);

// ── Add-ons ──────────────────────────────────────────────────────────

/**
 * Planned as if on, so the panel knows whether this bin could carry a rest at
 * all. The worker's own resolver, so the panel never explains a refusal that
 * the generator did not make.
 */
export const knifeRestProbe = (params: BinParams): KnifeRestPlan | null =>
  planKnifeRest({ ...params, knifeRest: { ...(params.knifeRest ?? {}), enabled: true } });

export const knifeRestLockFrom = (plan: KnifeRestPlan | null, t: TFunction): Lock =>
  plan === null ? t('binDesigner.knifeRest.needsSlots') : undefined;

/** The section's own walls and thickness can clear a lack of room, and a tab already on can always be changed back. */
export function pullTabLock(params: BinParams, t: TFunction): Lock {
  const reason = pullTabUnavailableReason(params);
  if (!reason || reason === 'binDesigner.pullTab.noRoom') return undefined;
  return resolvePullTab(params.pullTab).enabled ? undefined : t(reason);
}

/** An open editor stays closable, so an oversized loaded design can drop its mask. */
export function customShapeLock(
  shape: Pick<BinParams, 'width' | 'depth' | 'cellMask'>,
  t: TFunction,
  shapeEditorOpen: boolean
): Lock {
  const editing = shapeEditorOpen || isPartialMask(shape.cellMask);
  return editing || fitsPatternSize(shape.width, shape.depth)
    ? undefined
    : t('binDesigner.size.customShapeNeedsSmallBin', {
        max: DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION,
      });
}

/**
 * Probed with the tray on whatever the toggle says, so the panel knows whether
 * this bin could carry one. What stands beside the tray only counts while it is
 * on. The worker's own resolver, so the panel never explains a rejection that
 * the generator did not make. `binDimensions` mirrors the worker's
 * `deriveDimensions`.
 */
export function slideTrayProbe(params: BinParams): SlideGeometry {
  const dim = binDimensions(params);
  const { innerW, innerD } = cutoutInterior(params);
  const input = slideInputFromDims(
    params,
    {
      innerW,
      innerD,
      wallHeight: dim.wallHeight,
      collarHeight: Math.max(0, params.extraWallHeightMm ?? 0),
      hasLip: params.base.stackingLip,
      gridUnitMmX: params.gridUnitMm,
    },
    isPartialMask(params.cellMask)
  );
  return resolveSlideGeometry({ ...input, slide: { ...input.slide, enabled: true } });
}

const SLIDE_REJECTION: Record<Exclude<SlideRejection, 'disabled'>, string> = {
  'no-cavity': 'binDesigner.slideTray.unavailable.noCavity',
  'slot-conflict': 'binDesigner.slideTray.unavailable.slotConflict',
  'unsupported-shape': 'binDesigner.slideTray.unavailable.unsupportedShape',
  'no-bearing': 'binDesigner.slideTray.unavailable.noBearing',
  'rail-below-floor': 'binDesigner.slideTray.unavailable.railBelowFloor',
  'rim-too-low': 'binDesigner.slideTray.unavailable.rimTooLow',
  'wall-tapers': 'binDesigner.slideTray.unavailable.wallTapers',
  'bin-too-shallow': 'binDesigner.slideTray.unavailable.binTooShallow',
  'bin-too-narrow': 'binDesigner.slideTray.unavailable.trayTooSmall',
  'tray-too-thin': 'binDesigner.slideTray.unavailable.trayTooSmall',
  'tray-too-wide': 'binDesigner.slideTray.unavailable.trayTooWide',
  'tray-meets-divider': 'binDesigner.slideTray.unavailable.trayMeetsDivider',
};

export const slideTrayLockFrom = (geometry: SlideGeometry, t: TFunction): Lock =>
  geometry.rejection && geometry.rejection !== 'disabled'
    ? t(SLIDE_REJECTION[geometry.rejection])
    : undefined;

/** The bins that no setting of the tray makes one for. */
const TRAYLESS_BINS: ReadonlySet<SlideRejection | null> = new Set<SlideRejection>([
  'no-cavity',
  'slot-conflict',
  'unsupported-shape',
]);

/**
 * Locks the switch only where the kind of bin rules a tray out. The tray's
 * settings show only while it is on, so for any other reason a locked switch
 * would hide the way out. A tray that is on stays live, so it can be turned off.
 */
export function slideTrayLock(params: BinParams, t: TFunction, probed?: SlideGeometry): Lock {
  if (params.slide.enabled) return undefined;
  const geometry = probed ?? slideTrayProbe(params);
  return TRAYLESS_BINS.has(geometry.rejection) ? slideTrayLockFrom(geometry, t) : undefined;
}

/** Why the bin is built without the tray that the design asks for. */
export const missingSlideTray = (params: BinParams, t: TFunction): Lock =>
  params.slide.enabled ? slideTrayLockFrom(slideTrayProbe(params), t) : undefined;

export const overhangFeetLock = (params: BinParams, t: TFunction): Lock =>
  customShapeGate(params, t) ?? (hasDetachableFeet(params.base) ? t(FEET_SUPERSEDE) : undefined);

export const overhangTaperLock = customShapeGate;

const SLANT_BLOCKER_LABEL: Record<Exclude<SlantBlocker, 'openFloor'>, string> = {
  overhang: 'binDesigner.overhang.title',
  customShape: 'binDesigner.shape.customShape',
  meshPocket: 'binDesigner.cutouts.shapeName.mesh',
  trayBottom: 'binDesigner.lidBottom',
  slide: 'binDesigner.slideTray.title',
  knifeRest: 'binDesigner.knifeRest.title',
  floorPattern: 'binDesigner.base.floorPattern',
  detachableFeet: 'binDesigner.detachableFeet',
  removableDividers: 'binDesigner.slottedInteriorSummary',
  pullTab: 'binDesigner.pullTab.title',
};

/** The feature that keeps the slant off, named by the label of its own control. */
function slantBlockerName(params: BinParams, t: TFunction): string | null {
  const blocker = slantBlocker(params);
  if (!blocker) return null;
  if (blocker === 'openFloor') {
    return t(params.base.spacer ? 'binDesigner.spacer' : 'binDesigner.lightweight');
  }
  // A nesting base and a lid base share one style; name the tile the user picked.
  if (blocker === 'trayBottom' && deriveBodyType(params.base) === 'nesting') {
    return t('binDesigner.base.bodyType.nesting');
  }
  return t(SLANT_BLOCKER_LABEL[blocker]);
}

/** Why the slant cannot build with these settings; the panel also says it while the slant is on. */
export function slantUnavailable(params: BinParams, t: TFunction): Lock {
  const feature = slantBlockerName(params, t);
  return feature ? t('binDesigner.slant.unavailable', { feature }) : undefined;
}

/** A slant that is on stays live, so it can be turned off. */
export const slantLock = (params: BinParams, t: TFunction): Lock =>
  params.slant === undefined ? slantUnavailable(params, t) : undefined;

const LOW_FRONT_BLOCKER_LABEL: Record<Exclude<LowFrontBlocker, 'noWalls' | 'tooShort'>, string> = {
  customShape: 'binDesigner.shape.customShape',
  solidBin: 'binDesigner.solidInteriorSummary',
  slide: 'binDesigner.slideTray.title',
  removableDividers: 'binDesigner.slottedInteriorSummary',
};

/** Why the floor cannot carry a texture. */
export const floorTextureUnavailable = (params: BinParams, t: TFunction): Lock =>
  raisedShapesFloor(params) ? undefined : t('binDesigner.floorTexture.noFloor');

/** A texture that is on stays live, so it can be turned off. */
export const floorTextureLock = (params: BinParams, t: TFunction): Lock =>
  params.floorTexture === undefined ? floorTextureUnavailable(params, t) : undefined;

/** Why the walls cannot carry a texture. */
export function wallTextureUnavailable({ base }: BinParams, t: TFunction): Lock {
  if (!base.spacer && !isEffectiveTile(base)) return undefined;
  const feature = t(base.spacer ? 'binDesigner.spacer' : 'binDesigner.tile');
  return t('binDesigner.lowFront.unavailable', { feature });
}

/** A texture that is on stays live, so it can be turned off. */
export const wallTextureLock = (params: BinParams, t: TFunction): Lock =>
  params.wallTexture === undefined ? wallTextureUnavailable(params, t) : undefined;

/** Why the top of the lid cannot carry a texture. */
export const lidTextureUnavailable = ({ lid }: BinParams, t: TFunction): Lock =>
  lid.stackableTop && !isSlideLid(lid) && (!lid.stackLipOnly || lid.separateStackPlate)
    ? t('binDesigner.lid.text.disabledStackable')
    : undefined;

/** A texture that is on stays live, so it can be turned off. */
export const lidTextureLock = (params: BinParams, t: TFunction): Lock =>
  params.lid.texture === undefined ? lidTextureUnavailable(params, t) : undefined;

/** Why the low front cannot build with these settings. */
export function lowFrontUnavailable(params: BinParams, t: TFunction): Lock {
  const blocker = lowFrontBlocker(params);
  if (blocker === null) return undefined;
  if (blocker === 'tooShort') return t('binDesigner.settingsSync.tooShort');
  const label =
    blocker === 'noWalls'
      ? params.base.spacer
        ? 'binDesigner.spacer'
        : 'binDesigner.tile'
      : LOW_FRONT_BLOCKER_LABEL[blocker];
  return t('binDesigner.lowFront.unavailable', { feature: t(label) });
}

/** A low front that is on stays live, so it can be turned off. */
export const lowFrontLock = (params: BinParams, t: TFunction): Lock =>
  params.lowFront === undefined ? lowFrontUnavailable(params, t) : undefined;

export function lowFrontLabelProblemText(problem: LowFrontLabelProblem, t: TFunction): string {
  switch (problem) {
    case 'tooShort':
      return t('binDesigner.settingsSync.tooShort');
    case 'tooNarrow':
      return t('binDesigner.lowFront.label.tooNarrow');
    case 'taper':
      return t('binDesigner.lowFront.unavailable', {
        feature: t('binDesigner.overhang.taper.title'),
      });
  }
}

/** A label that is on stays live, so it can be turned off. */
export function lowFrontLabelLock(params: BinParams, t: TFunction): Lock {
  const { lowFront } = params;
  if (!lowFront || lowFront.label || lowFrontBlocker(params) !== null) return undefined;
  const { problem } = planLowFrontLabel({
    ...params,
    lowFront: { ...lowFront, label: { plates: 'wide' } },
  });
  return problem === null ? undefined : lowFrontLabelProblemText(problem, t);
}

// ── Lid and split ────────────────────────────────────────────────────

/**
 * The lid needs a stacking lip the bin lacks. A sliding lid runs in a channel
 * of its own, and its flush placement needs the lip ABSENT, so the need follows
 * the attachment, as `shouldGenerateLid` does. A slanted bin has no lip to turn
 * back on, so its blocker speaks instead.
 */
export function lidNeedsStackingLip(
  params: BinParams,
  issues: readonly LidCompatibilityIssue[]
): boolean {
  const slanted = issues.some((issue) => issue.id === 'slanted');
  return !isSlideLid(params.lid) && !params.base.stackingLip && !slanted;
}

/** The lip comes first: fix that, then the features that block the lid. */
export function lidLock(
  params: BinParams,
  t: TFunction,
  issues: readonly LidCompatibilityIssue[] = checkLidCompatibility(params)
): Lock {
  if (lidNeedsStackingLip(params, issues)) return t('binDesigner.lid.requiresStackingLip');
  const blockers = issues.filter((issue) => issue.severity === 'blocker');
  return buildBlockerReason(blockers, t) ?? undefined;
}

export const lidCutoutsLock = (params: BinParams, t: TFunction): Lock =>
  lidCutoutsAllowed(params) ? undefined : t('binDesigner.lid.editCutoutsBlocked');

/** The fill overrides the relief, so its toggle would do nothing. */
export const relieveInteriorLock = (params: BinParams, t: TFunction): Lock =>
  lidHasFill(params) ? t('binDesigner.lid.relieveInteriorFillReason') : undefined;

/**
 * The alignment connector is a floor scarf that needs a solid floor. The cut
 * planes of a lightweight base land over its hollow recesses, so the worker
 * turns it off there; wall connectors stay available.
 */
export const splitAlignmentLock = (params: BinParams, t: TFunction): Lock =>
  (params.base.lightweight || params.base.spacer) && !isSocketlessBase(params.base.style)
    ? t('binDesigner.splitConnectorsUnavailableLightweight')
    : undefined;

// ── Every lock ───────────────────────────────────────────────────────

/** A control that the panel greys out, named by the setting that it writes, with the panel's reason. */
export interface ControlLock {
  readonly control: LockedControl;
  readonly reason: string;
}

/**
 * Each control that the bin designer's panel locks for these settings, with its
 * reason. A control inside a part that is off or locked is left out, because
 * the panel shows a toggle's own controls only while it is on and live. A
 * control that a rule disables stays in with the rule's reason, also where the
 * panel hides it or shows the reason in its place (a base family's note, the
 * foot lattice hint): a reader can then say why the setting is out of reach.
 */
export function controlLocks(params: BinParams, t: TFunction, facts: LockFacts): ControlLock[] {
  const locks: ControlLock[] = [];
  const add = (control: LockedControl, reason: Lock): void => {
    if (reason !== undefined) locks.push({ control, reason });
  };
  const base = params.base;

  const magnet = magnetLock(params, t);
  add('base.magnet', magnet);
  if (hasMountingMagnets(base) && magnet === undefined) {
    add('base.magnetChamfer', magnetChamferLock(base, t));
  }
  add('base.screw', screwLock(params, t));
  add('base.feet', detachableFeetLock(params, t));
  add('base.halfSockets', halfSocketsLock(params, t));
  if (!isSocketlessBase(base.style)) {
    const lattice = footLatticeLocks(params);
    const reason = lattice.reasonKey === null ? undefined : t(lattice.reasonKey);
    add('base.footLatticeX', lattice.lockedX ? reason : undefined);
    add('base.footLatticeY', lattice.lockedY ? reason : undefined);
  }
  add('base.lightweight', lightweightLock(params, t));
  add('floorPattern.enabled', floorPatternLock(params, t));
  add('floorTexture', floorTextureLock(params, t));
  add('base.stackingLip', stackingLipLock(params, t));
  add('base.rimFillet', rimFilletLock(params, t));
  add('base.lipNotches', lipNotchesLock(params, t));

  for (const card of INTERIOR_CARDS) add(`interior.${card}`, interiorCardLock(params, card, t));
  if (params.style === 'solid') add('cutouts', cutoutsLock(params, t));
  if (params.style === 'standard') add('raisedShapes', raisedShapesLock(params, t));

  const footprint = customShapeGate(params, t);
  if (params.style === 'standard') {
    const labelTabs = footprint ?? labelTabsLock(params, t);
    add('label.enabled', labelTabs);
    if (params.label.enabled && labelTabs === undefined) {
      add('label.mode.socket', labelSocketLockFrom(labelSocketPlan(params, facts.nozzleSizeMm), t));
    }
  }
  const wallPattern = wallPatternLock(params, t);
  add('wallPattern.enabled', wallPattern);
  if (params.wallPattern.enabled && wallPattern === undefined) {
    add('wallPattern.dividers', dividerPatternLock(params, t));
  }
  add('wallTexture', wallTextureLock(params, t));
  add(
    'wallLabelSlots.enabled',
    wallLabelSlotsLockFrom(wallLabelSlotProbe(params, facts.nozzleSizeMm), t)
  );

  add('surfaceText.walls', wallTextLock(params, t));
  if (params.lid.enabled) add('surfaceText.lidText', lidTextLock(params, t));
  add('surfaceText.floorText', floorTextLock(params, t));

  add('scoop.enabled', footprint ?? scoopLock(params, t));
  add('handles.enabled', handlesLock(params, t));
  const wallCutouts = wallCutoutsLock(params, t);
  add('walls.enabled', wallCutouts);
  if (params.walls.enabled && wallCutouts === undefined) {
    add('walls.openSide', openSideLock(params, t));
  }
  add('interiorFilletMm', interiorFilletLock(params, t));

  add('knifeRest.enabled', knifeRestLockFrom(knifeRestProbe(params), t));
  add('pullTab.enabled', pullTabLock(params, t));
  add('cellMask', customShapeLock(params, t, facts.shapeEditorOpen));
  add('slide.enabled', slideTrayLock(params, t));
  if (bodyOverhangEnabled(params)) {
    add('overhang.feet', overhangFeetLock(params, t));
    add('overhang.taper', overhangTaperLock(params, t));
  }
  add('slant', slantLock(params, t));
  add('lowFront', lowFrontLock(params, t));
  add('lowFront.label', lowFrontLabelLock({ ...params, nozzleSizeMm: facts.nozzleSizeMm }, t));

  add('lid.enabled', lidLock(params, t));
  // The lid's controls follow the stored flag, so they show under a locked lid too.
  if (params.lid.enabled) {
    add('lid.cutouts', lidCutoutsLock(params, t));
    add('lid.relieveInterior', relieveInteriorLock(params, t));
    add('lid.texture', lidTextureLock(params, t));
  }
  add('splitConnectors.enabled', splitAlignmentLock(params, t));

  return locks;
}
