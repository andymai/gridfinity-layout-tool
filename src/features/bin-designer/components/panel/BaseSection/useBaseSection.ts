import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useSettingsStore } from '@/core/store/settings';
import { useTranslation } from '@/i18n';
import { resolveConstraints, getFeatureStatus } from '@/shared/constraints';
import { resolveDetachableFeet } from '@/shared/utils/detachableFeetPlan';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import {
  DEFAULT_DETACHABLE_PIN_DIAMETER_MM,
  hasDetachableFeet as hasDetachableFeetFor,
} from '@/features/bin-designer/types/base';
import type {
  BinParams,
  FloorPatternType,
  FootLattice,
  LightweightMode,
  LipTipStyle,
  TrayAttachment,
  LidMagnetConfig,
  LidRailSide,
  TrayBottomConfig,
  WallPatternType,
} from '@/features/bin-designer/types';
import { maxBinRimFilletRadius } from '@/shared/utils/rimFillet';
import {
  detachableFeetLock,
  floorPatternLock,
  footLatticeLocks,
  halfSocketsLock,
  lightweightLock,
  lipNotchesLock,
  magnetLock,
  rimFilletLock,
  screwLock,
  stackingLipLock,
} from '@/features/bin-designer/utils/controlLocks';
import {
  DEFAULT_FLOOR_PATTERN_CONFIG,
  DEFAULT_PATTERN_SCALE,
  resolveTrayBottomConfig,
  FLOOR_PATTERN_TYPES,
  hasMountingMagnets,
  isNestingBase,
  isScrewStyle,
  LID_MAGNET_HOLE_LIMITS,
  LID_MAGNET_DEPTH_MIN_MM,
  LID_MAGNET_DEPTH_MAX_MM,
  LID_MAGNET_EDGE_COUNT_MIN,
  LID_MAGNET_EDGE_COUNT_MAX,
  LID_MAGNET_EDGE_COUNT_STEP,
  LID_MAGNET_DEPTH_STEP_MM,
} from '@/features/bin-designer/types';
import { assessFloorPatternFit } from '@/features/bin-designer/utils/floorPatternFit';
import {
  BIN_MAGNET_HOLE_LIMITS,
  DESIGNER_CONSTRAINTS,
  fitsPatternSize,
} from '@/features/bin-designer/constants';
import {
  DEFAULT_FOOT_LATTICE,
  DEFAULT_LIGHTWEIGHT_MODE,
  footWallMm,
  resolveLipTip,
  isSocketlessBase,
} from '@/features/bin-designer/types/base';
import { deriveBodyType } from './bodyType';
import { useBodyTypeSwitch } from './useBodyTypeSwitch';
import { finalizeBaseParams } from './finalizeBaseParams';
import {
  omitDetachableFeet,
  turnOffFeet,
  turnOnFeature,
} from '@/features/bin-designer/utils/turnOn';
import { withSwitchedFootWall } from '@/features/bin-designer/utils/footWall';
import { FOOT_WALL_STOPS, needsThinWallSetting } from './footWallStops';
import { useHoleOptions } from './useHoleOptions';
import { explicitMagnetHole } from '@/shared/utils/magnetFit';
import type { MagnetHole } from '@/shared/utils/magnetFit';

/** Two slicers differ by more than a smaller saving. */
const MIN_SAVING_PERCENT = 3;

/** Narrow a picker selection to the subset the floor supports. */
function isFloorPatternType(pattern: WallPatternType): pattern is FloorPatternType {
  return (FLOOR_PATTERN_TYPES as readonly WallPatternType[]).includes(pattern);
}

/** The rest of each foot-lattice note, shown behind its info dot. */
const FOOT_LATTICE_DETAIL: Partial<Record<string, string>> = {
  'binDesigner.footLattice.hint': 'binDesigner.footLattice.hintDetail',
  'binDesigner.footLattice.customShapeHint': 'binDesigner.footLattice.customShapeHintDetail',
  'binDesigner.footLattice.fractionalHint': 'binDesigner.footLattice.fractionalHintDetail',
};

export function useBaseSection() {
  const t = useTranslation();
  const { params, updateBase, updateFloorPattern, setParams } = useDesignerStore(
    useShallow((s) => ({
      params: s.params,
      updateBase: s.updateBase,
      updateFloorPattern: s.updateFloorPattern,
      setParams: s.setParams,
    }))
  );
  const setBodyType = useBodyTypeSwitch();

  const base = params.base;
  const hasMagnet = hasMountingMagnets(base);
  const nestingBase = isNestingBase(base);
  const hasScrew = isScrewStyle(base.style);
  const trayBottom = resolveTrayBottomConfig(base.trayBottom, params.lid.retentionMagnet);
  const hasHalfSockets = base.halfSockets;
  const holes = useHoleOptions(base, updateBase);
  const hasDetachableFeet = hasDetachableFeetFor(base);
  const {
    lockedX: footLatticeLockedX,
    lockedY: footLatticeLockedY,
    reasonKey: footLatticeLockReason,
  } = useMemo(() => footLatticeLocks(params), [params]);
  // With both axes locked the control cannot act on anything, so it is dropped
  // rather than shown greyed, and `footLatticeInertReason` takes its slot to say
  // why. Nothing is concealed by dropping it: a locked axis reports the DEFAULT
  // lattice below, so there is never a stored customisation behind this that is
  // in force.
  const footLatticeInert = footLatticeLockedX && footLatticeLockedY;
  const footLatticeNoteKey = footLatticeLockReason ?? 'binDesigner.footLattice.hint';
  const footLatticeDetailKey = FOOT_LATTICE_DETAIL[footLatticeNoteKey];
  // The picker shows what a locked axis is built with rather than the stored
  // choice. The stored value is left alone so it comes back when the blocker does.
  const footLatticeX = footLatticeLockedX
    ? DEFAULT_FOOT_LATTICE
    : (base.footLatticeX ?? DEFAULT_FOOT_LATTICE);
  const footLatticeY = footLatticeLockedY
    ? DEFAULT_FOOT_LATTICE
    : (base.footLatticeY ?? DEFAULT_FOOT_LATTICE);

  // ── Detachable feet ──────────────────────────────────────────────────────
  // The shared predicate, not `base.feet === 'detachable'`: it also refuses a
  // socketless base and a spacer, which is what the geometry does. The local
  // copy left a flat-base bin reading "4 feet" over a bin that builds none.
  const detachablePlan = hasDetachableFeet ? resolveDetachableFeet(params) : null;
  // No pocket-aligned whole cell to stand a foot on. Reachable for a 1-wide bin
  // under the `half` lattice, and the panel has to say so: the alternative is a
  // bin that silently exports with no feet at all.
  const detachableUnplaceable = detachablePlan !== null && detachablePlan.placements.length === 0;

  const printSettings = useSettingsStore((s) => s.settings.printSettings);
  /** What the feature is saving in filament. Built-in feet are mostly infill, so on a low bin it is next to nothing. */
  const detachableSavingPercent = useMemo(() => {
    if (!hasDetachableFeet) return 0;
    const gramsOf = (bin: BinParams): number => estimatePrint(bin, printSettings).gramsFilament;
    const integral = gramsOf({ ...params, base: omitDetachableFeet(base) });
    if (integral <= 0) return 0;
    const percent = Math.round((1 - gramsOf(params) / integral) * 100);
    return percent < MIN_SAVING_PERCENT ? 0 : percent;
  }, [params, base, hasDetachableFeet, printSettings]);

  // Feature statuses and disabled reasons from constraint engine
  const detachableFeetStatus = getFeatureStatus(params, 'base.detachableFeet');
  const magnetStatus = getFeatureStatus(params, 'base.magnet');
  const screwStatus = getFeatureStatus(params, 'base.screw');
  const halfSocketsStatus = getFeatureStatus(params, 'base.halfSockets');
  const lightweightStatus = getFeatureStatus(params, 'base.lightweight');

  const bodyType = deriveBodyType(base);

  // ── Which subsections this body has ──────────────────────────────────────
  // Asked of the constraint engine rather than answered by a body-type table:
  // the engine is what decides these pairings, so a rule added later moves the
  // UI with it and the two cannot drift. `available || enabled`, because a
  // feature the engine has just cleared must still show the row that turns it
  // back on, and a stale `enabled` without `available` would otherwise vanish
  // mid-edit.
  const applies = (status: { available: boolean; enabled: boolean }): boolean =>
    status.available || status.enabled;

  // A socketless base has no feet at all, which is geometry rather than a rule:
  // there is nothing for a lattice or a half socket to describe.
  const hasFeet = !isSocketlessBase(base.style);

  const floorPatternStatusForApplies = getFeatureStatus(params, 'floorPattern');

  const showMounting = applies(magnetStatus) || applies(screwStatus);
  const showFeet =
    hasFeet && (applies(detachableFeetStatus) || applies(halfSocketsStatus) || !footLatticeInert);
  /**
   * Whether the underside relief would lift the block the toggle is reporting.
   *
   * Asked of the engine against a hypothetical `underside` selection rather
   * than matched against a list of fixable reasons. The mode-split pairs
   * (`scoop`, `cutouts`) already read `undersideReliefSelected` while the
   * feature is OFF, and a list would have to be revisited every time one is
   * added. Inserts stay mutual across both modes, so they correctly answer
   * false here and no fix is offered for them.
   */
  const undersideReliefUnblocks =
    !lightweightStatus.available &&
    !hasDetachableFeet &&
    getFeatureStatus(
      { ...params, base: { ...params.base, lightweightMode: 'underside' } },
      'base.lightweight'
    ).available;

  // The escape hatch has to keep the family on screen: on a tile or a solid
  // board BOTH floor features are disabled, and hiding the section unmounts
  // the one control that can lift the block — the exact trap the pre-#3571
  // layout avoided by rendering the mode picker unconditionally.
  const showFloor =
    applies(lightweightStatus) || applies(floorPatternStatusForApplies) || undersideReliefUnblocks;

  /**
   * Why a family is not on offer, kept next to the heading rather than removing
   * the heading with it.
   *
   * The engine's own reason, never a restatement: the first feature in the
   * family that has one speaks for all of them, because on every body that
   * hides a family the same archetype is what disabled each of its features.
   * Restating it here would be a second source of truth for pairings `rules.ts`
   * already owns.
   */
  const familyReason = (...statuses: readonly { reason?: string }[]): string | undefined => {
    const found = statuses.find((status) => status.reason !== undefined);
    return found?.reason ? t(found.reason) : undefined;
  };

  const mountingUnavailable = showMounting ? undefined : familyReason(magnetStatus, screwStatus);
  const feetUnavailable = showFeet
    ? undefined
    : familyReason(halfSocketsStatus, detachableFeetStatus);
  const floorUnavailable = showFloor
    ? undefined
    : familyReason(lightweightStatus, floorPatternStatusForApplies);

  const commit = useCallback(
    (resolved: BinParams) => {
      setParams(finalizeBaseParams(resolved));
    },
    [setParams]
  );

  const magnetDisabledReason = magnetLock(params, t);
  const screwDisabledReason = screwLock(params, t);
  const halfSocketsDisabledReason = halfSocketsLock(params, t);
  const lightweightDisabledReason = lightweightLock(params, t);

  const toggleMagnet = useCallback(() => {
    // Only block enabling — allow disabling so users can recover from invalid states
    if (!hasMagnet && !magnetStatus.available) return;
    const { params: resolved } = resolveConstraints(params, {
      feature: 'base.magnet',
      enabled: !hasMagnet,
    });
    commit(resolved);
  }, [params, hasMagnet, magnetStatus.available, commit]);

  const toggleScrew = useCallback(() => {
    if (!hasScrew && !screwStatus.available) return;
    const { params: resolved } = resolveConstraints(params, {
      feature: 'base.screw',
      enabled: !hasScrew,
    });
    commit(resolved);
  }, [params, hasScrew, screwStatus.available, commit]);

  const toggleStackingLip = useCallback(() => {
    updateBase({ stackingLip: !base.stackingLip });
  }, [base.stackingLip, updateBase]);

  const setLipTip = useCallback(
    (tip: LipTipStyle) => {
      commit({ ...params, base: { ...params.base, lipTip: tip } });
    },
    [params, commit]
  );

  // Off is stored as absent, so switching it back off restores the design's
  // community fingerprint rather than leaving a `false` behind.
  const toggleLipNotches = useCallback(() => {
    const { lipNotches, ...rest } = params.base;
    commit({ ...params, base: lipNotches === true ? rest : { ...rest, lipNotches: true } });
  }, [params, commit]);

  const toggleRimFillet = useCallback(() => {
    updateBase({ rimFillet: !base.rimFillet });
  }, [base.rimFillet, updateBase]);
  const setRimFilletRadius = useCallback(
    (radius: number) => {
      updateBase({ rimFilletRadius: radius });
    },
    [updateBase]
  );

  const toggleLightweight = useCallback(() => {
    if (!base.lightweight && !lightweightStatus.available) return;
    const { params: resolved } = resolveConstraints(params, {
      feature: 'base.lightweight',
      enabled: !base.lightweight,
    });
    commit(resolved);
  }, [params, base.lightweight, lightweightStatus.available, commit]);

  /**
   * Switch which side the lite floor opens from.
   *
   * Routed through the constraint engine rather than `updateBase` because the
   * mode decides three rule pairs: coming back to Interior with a finger scoop,
   * drainage holes or cutouts on has to clear them, exactly as enabling the
   * feature would. The change is applied first and then re-resolved as a no-op
   * toggle of `base.lightweight` — re-asserting its current value — so the
   * engine's protection for "the feature the user just enabled" keeps
   * lightweight itself on while the incompatible set is cleared around it.
   */
  const setLightweightMode = useCallback(
    (mode: LightweightMode) => {
      const withMode: BinParams = {
        ...params,
        base: withSwitchedFootWall(params.base, { ...params.base, lightweightMode: mode }),
      };
      const { params: resolved } = resolveConstraints(withMode, {
        feature: 'base.lightweight',
        enabled: withMode.base.lightweight,
      });
      commit(resolved);
    },
    [params, commit]
  );

  /**
   * Turn the lightweight floor on THROUGH the underside relief.
   *
   * Offered where the interior relief is blocked but the underside one is not,
   * which is the case `setLightweightMode` cannot serve: it re-asserts the
   * feature's current value, so on a bin where the toggle is the thing being
   * blocked it would switch the mode and leave the feature off.
   */
  const enableUndersideRelief = useCallback(() => {
    const withMode: BinParams = {
      ...params,
      base: withSwitchedFootWall(params.base, { ...params.base, lightweightMode: 'underside' }),
    };
    const { params: resolved } = resolveConstraints(withMode, {
      feature: 'base.lightweight',
      enabled: true,
    });
    commit(resolved);
  }, [params, commit]);

  const footWallOptions = useMemo(
    () => FOOT_WALL_STOPS.map(({ value, key }) => ({ value, description: t(key) })),
    [t]
  );

  const setFootWall = useCallback(
    (thickness: number) => {
      if (thickness === footWallMm(params.base)) return;
      commit({ ...params, base: { ...params.base, footWallThickness: thickness } });
    },
    [params, commit]
  );

  const toggleHalfSockets = useCallback(() => {
    if (!hasHalfSockets && !halfSocketsStatus.available) return;
    const { params: resolved } = resolveConstraints(params, {
      feature: 'base.halfSockets',
      enabled: !hasHalfSockets,
    });
    commit(resolved);
  }, [params, hasHalfSockets, halfSocketsStatus.available, commit]);

  const setFootLatticeX = useCallback(
    (lattice: FootLattice) => {
      updateBase({ footLatticeX: lattice });
    },
    [updateBase]
  );

  const setFootLatticeY = useCallback(
    (lattice: FootLattice) => {
      updateBase({ footLatticeY: lattice });
    },
    [updateBase]
  );

  const updateTrayBottom = useCallback(
    (patch: Partial<TrayBottomConfig>) => {
      updateBase({ trayBottom: { ...trayBottom, ...patch } });
    },
    [updateBase, trayBottom]
  );

  const setTrayAttachment = useCallback(
    (attachment: TrayAttachment) => updateTrayBottom({ attachment }),
    [updateTrayBottom]
  );

  const setRetentionMagnet = useCallback(
    (patch: Partial<LidMagnetConfig>) => {
      const retentionMagnet = { ...params.lid.retentionMagnet, ...patch };
      setParams({
        lid: { ...params.lid, retentionMagnet },
        base: { ...base, trayBottom: { ...trayBottom, retentionMagnet } },
      });
    },
    [base, params.lid, setParams, trayBottom]
  );

  const setNestingMagnet = useCallback(
    (key: 'depth' | 'edgeMagnets', value: number) => {
      const [min, max] =
        key === 'depth'
          ? [LID_MAGNET_DEPTH_MIN_MM, LID_MAGNET_DEPTH_MAX_MM]
          : [LID_MAGNET_EDGE_COUNT_MIN, LID_MAGNET_EDGE_COUNT_MAX];
      const clamped = Math.min(
        max,
        Math.max(min, key === 'edgeMagnets' ? Math.round(value) : value)
      );
      setRetentionMagnet({ [key]: clamped });
    },
    [setRetentionMagnet]
  );

  const setTrayExtraHeight = useCallback(
    (extraHeightMm: number) => updateTrayBottom({ extraHeightMm }),
    [updateTrayBottom]
  );

  const toggleTrayRail = useCallback(
    (side: LidRailSide) =>
      updateTrayBottom({
        clickRails: { ...trayBottom.clickRails, [side]: !trayBottom.clickRails[side] },
      }),
    [updateTrayBottom, trayBottom]
  );

  // ── Floor pattern ────────────────────────────────────────────────
  // Drainage / ventilation holes through the floor slab and the feet below it.
  const floorPattern = params.floorPattern ?? DEFAULT_FLOOR_PATTERN_CONFIG;
  const floorPatternStatus = getFeatureStatus(params, 'floorPattern');
  const tooLargeForFloorPattern = !fitsPatternSize(params.width, params.depth);
  const floorPatternDisabledReason = floorPatternLock(params, t);

  const toggleFloorPattern = useCallback(() => {
    if (!floorPattern.enabled && (!floorPatternStatus.available || tooLargeForFloorPattern)) {
      return;
    }
    const { params: resolved } = resolveConstraints(params, {
      feature: 'floorPattern',
      enabled: !floorPattern.enabled,
    });
    commit(resolved);
  }, [params, floorPattern.enabled, floorPatternStatus.available, tooLargeForFloorPattern, commit]);

  const setFloorPatternType = useCallback(
    (pattern: WallPatternType | null) => {
      // The picker's "none" entry is the off switch, so it has to route through
      // the constraint engine like the toggle rather than just clearing the type.
      if (pattern === null) {
        const { params: resolved } = resolveConstraints(params, {
          feature: 'floorPattern',
          enabled: false,
        });
        commit(resolved);
        return;
      }
      if (!isFloorPatternType(pattern)) return;
      if (tooLargeForFloorPattern && !floorPattern.enabled) return;
      updateFloorPattern({ pattern, enabled: true });
    },
    [params, commit, updateFloorPattern, tooLargeForFloorPattern, floorPattern.enabled]
  );

  const setFloorPatternScale = useCallback(
    (percent: number) => updateFloorPattern({ scale: percent / 100 }),
    [updateFloorPattern]
  );

  const floorPatternFit = useMemo(() => assessFloorPatternFit(params), [params]);

  const setMagnetHole = useCallback(
    (next: MagnetHole) => {
      if (nestingBase) setRetentionMagnet(explicitMagnetHole(next));
      else updateBase({ magnetDiameter: next.hole, magnetClearance: next.clearance });
    },
    [nestingBase, setRetentionMagnet, updateBase]
  );

  const setMagnetHeight = useCallback(
    (depth: number) => {
      if (nestingBase) setNestingMagnet('depth', depth);
      else updateBase({ magnetDepth: depth });
    },
    [nestingBase, setNestingMagnet, updateBase]
  );

  const setMagnetEdgeCount = useCallback(
    (count: number) => {
      if (!nestingBase) return;
      setNestingMagnet('edgeMagnets', count);
    },
    [nestingBase, setNestingMagnet]
  );

  const setScrewDiameter = useCallback(
    (diameter: number) => {
      updateBase({ screwDiameter: diameter });
    },
    [updateBase]
  );

  const toggleDetachableFeet = useCallback(() => {
    if (!hasDetachableFeet && !detachableFeetStatus.available) return;
    const store = useDesignerStore.getState();
    if (hasDetachableFeet) turnOffFeet(store);
    else turnOnFeature(store, 'base.detachableFeet');
  }, [hasDetachableFeet, detachableFeetStatus.available]);

  const setPinDiameter = useCallback(
    (diameter: number) => {
      updateBase({ feetPinDiameter: diameter });
    },
    [updateBase]
  );

  return {
    state: {
      base,
      stackingLipLock: stackingLipLock(params, t),
      hasDetachableFeet,
      pinDiameter: base.feetPinDiameter ?? DEFAULT_DETACHABLE_PIN_DIAMETER_MM,
      detachableFootCount: detachablePlan?.placements.length ?? 0,
      detachableUnplaceable,
      detachableSavingPercent,
      hasMagnet,
      magnetCrushRibs: holes.crushRibs,
      magnetChamfer: holes.chamfer,
      magnetChamferUnavailable: holes.chamferUnavailable,
      magnetDiameter: nestingBase ? trayBottom.retentionMagnet.diameter : base.magnetDiameter,
      magnetDepth: nestingBase ? trayBottom.retentionMagnet.depth : base.magnetDepth,
      magnetClearance: nestingBase ? trayBottom.retentionMagnet.clearance : base.magnetClearance,
      magnetHoleLimits: nestingBase ? LID_MAGNET_HOLE_LIMITS : BIN_MAGNET_HOLE_LIMITS,
      magnetDepthMin: nestingBase
        ? LID_MAGNET_DEPTH_MIN_MM
        : DESIGNER_CONSTRAINTS.MIN_MAGNET_HEIGHT,
      magnetDepthMax: nestingBase
        ? LID_MAGNET_DEPTH_MAX_MM
        : DESIGNER_CONSTRAINTS.MAX_MAGNET_HEIGHT,
      magnetDepthStep: nestingBase
        ? LID_MAGNET_DEPTH_STEP_MM
        : DESIGNER_CONSTRAINTS.MAGNET_HEIGHT_STEP,
      magnetEdgeCount: trayBottom.retentionMagnet.edgeMagnets,
      magnetEdgeMin: LID_MAGNET_EDGE_COUNT_MIN,
      magnetEdgeMax: LID_MAGNET_EDGE_COUNT_MAX,
      magnetEdgeStep: LID_MAGNET_EDGE_COUNT_STEP,
      hasScrew,
      // A Nesting body places its retention magnets itself.
      showCornerHoles: (hasMagnet || hasScrew) && !nestingBase,
      cornerHolesOnly: holes.cornerHolesOnly,
      bodyType,
      trayBottom,
      hasHalfSockets,
      footLatticeX,
      footLatticeY,
      footLatticeLockedX,
      footLatticeLockedY,
      hasLightweight: base.lightweight,
      // Set by the layout, never here: the panel only reports it.
      lowProfile: base.lowProfile === true,
      lightweightMode: base.lightweightMode ?? DEFAULT_LIGHTWEIGHT_MODE,
      footWall: footWallMm(base),
      footWallOptions,
      footWallTooThinForSlicer: needsThinWallSetting(footWallMm(base), printSettings.nozzleSizeMm),
      lipTip: resolveLipTip(base),
      lipNotches: base.lipNotches === true,
      lipNotchesLock: lipNotchesLock(params, t),
      rimFilletLock: rimFilletLock(params, t),
      rimFilletRadius: Math.min(base.rimFilletRadius ?? 0.4, maxBinRimFilletRadius(params)),
      rimFilletMax: maxBinRimFilletRadius(params),
      undersideReliefUnblocks,
      // Which families of controls this body actually has. A hidden one is
      // never hiding a live setting: the engine clears what it disables.
      showMounting,
      showScrewMounting: applies(screwStatus),
      showFeet,
      showFloor,
      // A family this body cannot have keeps its heading and says why, so a
      // control never simply vanishes between one body type and the next.
      mountingUnavailable,
      feetUnavailable,
      floorUnavailable,
      showFootLattice: hasFeet && !footLatticeInert,
      // Why the lattice is not on offer, rendered in the slot it would have
      // occupied. Half sockets is the only cause with a control in this section
      // (and it sits directly above, so the note still lands at its cause); a
      // custom shape and a fractional axis are decided over in Shape, where
      // there is nothing local to hang it off, so this note is the whole
      // explanation the user gets and must not be limited to the half-socket
      // case.
      footLatticeInertReason: hasFeet && footLatticeInert ? t(footLatticeNoteKey) : undefined,
      footLatticeInertDetail:
        hasFeet && footLatticeInert && footLatticeDetailKey !== undefined
          ? t(footLatticeDetailKey)
          : undefined,
      floorPatternEnabled: floorPattern.enabled,
      floorPatternType: floorPattern.pattern,
      floorPatternScalePercent: Math.round((floorPattern.scale ?? DEFAULT_PATTERN_SCALE) * 100),
      floorPatternDoesNotFit: floorPattern.enabled && floorPatternFit === 'none',
    },
    handlers: {
      toggleDetachableFeet,
      setPinDiameter,
      detachableFeetDisabledReason: detachableFeetLock(params, t),
      toggleMagnet,
      toggleScrew,
      setCornerHolesOnly: holes.setCornerHolesOnly,
      toggleStackingLip,
      setLipTip,
      toggleLipNotches,
      toggleRimFillet,
      setRimFilletRadius,
      toggleLightweight,
      setLightweightMode,
      setFootWall,
      toggleHalfSockets,
      setFootLatticeX,
      setFootLatticeY,
      // Deliberately NOT locked by the feet: the lattice is the only thing that
      // seats a half-offset bin, detachable or not, so labelling it inert would
      // hide the one control that fixes a bin perching on the pocket ridges.
      // Half sockets and lightweight really are ignored and stay locked.
      footLatticeLockReason: t(footLatticeNoteKey),
      footLatticeLockDetail:
        footLatticeDetailKey === undefined ? undefined : t(footLatticeDetailKey),
      setBodyType,
      enableUndersideRelief,
      setTrayAttachment,
      setTrayExtraHeight,
      toggleTrayRail,
      setMagnetHole,
      setMagnetHeight,
      setMagnetEdgeCount,
      setMagnetCrushRibs: holes.setCrushRibs,
      setMagnetChamfer: holes.setChamfer,
      setScrewDiameter,
      toggleFloorPattern,
      setFloorPatternType,
      setFloorPatternScale,
      floorPatternDisabledReason,
      magnetDisabledReason,
      screwDisabledReason,
      halfSocketsDisabledReason,
      lightweightDisabledReason,
    },
  };
}
