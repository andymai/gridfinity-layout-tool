/**
 * The opt-in grid fit offered after a measured-mm drawer commit or a drawer
 * link. Owns the suggestion and its dismissal memory; the grid itself never
 * resizes here.
 */
import { useState, useCallback } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { batch } from '@/core/cqrs';
import { useLayoutStore, useToastStore } from '@/core/store';
import { useDrawerFitOfferStore } from '@/core/store/drawerFitOffer';
import type { Mutations } from '@/shared/contexts';
import { CONSTRAINTS, isFractional } from '@/core/constants';
import { axisFits, fitsDrawer, measuredHeightUnits, tightestFit } from '@/shared/utils/drawerFit';
import type { TightestFit } from '@/shared/utils/drawerFit';
import { fitPaddingToDrawer, plateDrawerOverflow } from '@/shared/utils/fitPaddingToDrawer';
import { fitBinsToPlate } from '@/shared/utils/overhangTrim';
import { plateFollowsDrawer, plateThatFillsDrawer } from '@/shared/utils/plateInDrawer';
import {
  trackDrawerHalfFitSuggestion,
  trackDrawerMeasuredCommitted,
  trackDrawerMeasurementCleared,
} from '@/shared/analytics/posthog';
import type {
  GridUnits,
  HeightUnits,
  Layout,
  MeasuredDrawerMm,
  StoredBaseplateParams,
} from '@/core/types';
import { effectiveGridUnitMmY, gridUnits } from '@/core/types';
import { useTranslation } from '@/i18n';

/**
 * A grid fit offered (never auto-applied) after a measured-mm commit. The user
 * opts in via the suggestion card; the grid never resizes on its own.
 * `isHalf` fits use a half-unit grid, so accepting also turns half-grid on.
 */
export interface DrawerFitSuggestion {
  width: GridUnits;
  depth: GridUnits;
  slackWidthMm: number;
  slackDepthMm: number;
  isHalf: boolean;
}

export interface DrawerFitInputs {
  updateDrawer: Mutations['updateDrawer'];
  setBaseplateParams: Mutations['setBaseplateParams'];
  updateBin: Mutations['updateBin'];
  moveBinToStaging: Mutations['moveBinToStaging'];
  layout: Layout;
  halfGridMode: boolean;
  setHalfGridMode: (enabled: boolean) => unknown;
  gridUnitMm: number;
  gridUnitMmY: number;
  heightUnitMm: number;
  drawerWidth: GridUnits;
  drawerDepth: GridUnits;
  measuredMm: MeasuredDrawerMm | undefined;
  activeLayoutId: string;
}

/** The smallest grid, given only when even it is larger than the measured drawer. */
export interface DrawerNoFit {
  readonly minWidthMm: number;
  readonly minDepthMm: number;
}

function suggestionFor(
  fit: TightestFit,
  drawerWidth: number,
  drawerDepth: number
): DrawerFitSuggestion | null {
  if (!fitsDrawer(fit)) return null;
  if (fit.width.units === drawerWidth && fit.depth.units === drawerDepth) return null;
  return {
    width: gridUnits(fit.width.units),
    depth: gridUnits(fit.depth.units),
    slackWidthMm: fit.width.slackMm,
    slackDepthMm: fit.depth.slackMm,
    isHalf: fit.isHalf,
  };
}

/**
 * Padding that a person set can overflow the drawer once a tighter grid lands,
 * so the overflowing axes shrink the way the baseplate panel's Fit padding to
 * drawer does. Null when the plate still fits.
 */
function paddingThatFitsDrawer(layout: Layout): StoredBaseplateParams | null {
  const params = layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS;
  const measured = layout.drawer.measuredMm;
  if (measured === undefined || params.syncWithLayout === false) return null;
  const gridWidthMm = layout.drawer.width * layout.gridUnitMm;
  const gridDepthMm = layout.drawer.depth * effectiveGridUnitMmY(layout);
  const overflow = plateDrawerOverflow(
    gridWidthMm + params.paddingLeft + params.paddingRight,
    gridDepthMm + params.paddingFront + params.paddingBack,
    measured
  );
  if (overflow === null) return null;
  return { ...params, ...fitPaddingToDrawer(params, gridWidthMm, gridDepthMm, measured) };
}

export function useDrawerFitSuggestion({
  updateDrawer,
  setBaseplateParams,
  updateBin,
  moveBinToStaging,
  layout,
  halfGridMode,
  setHalfGridMode,
  gridUnitMm,
  gridUnitMmY,
  heightUnitMm,
  drawerWidth,
  drawerDepth,
  measuredMm,
  activeLayoutId,
}: DrawerFitInputs) {
  const t = useTranslation();
  const addToast = useToastStore((state) => state.addToast);

  // The suggestion is anchored to the layout, drawer dims, grid pitch AND
  // measurement it was computed against. The derived value below discards it
  // the moment any drifts (layout switch, undo, stepper edit, canvas
  // drag-resize, or a pitch change), so accepting never applies unit counts
  // derived at a different pitch (9.5 units fitted at 42mm are the wrong
  // physical size at 40mm) or for a measurement that undo replaced.
  const [halfFit, setHalfFit] = useState<{
    suggestion: DrawerFitSuggestion;
    layoutId: string;
    baseWidth: number;
    baseDepth: number;
    basePitchX: number;
    basePitchY: number;
    measuredWidthMm: number;
    measuredDepthMm: number;
    /** Judged by the measurement that this one replaced, so it cannot be read later. */
    plateFollows: boolean;
  } | null>(null);
  // Remembers a dismissed fit so re-committing the SAME measured drawer doesn't
  // re-nag. Keyed by layout + measured mm; cleared when the measurement is
  // cleared. A different measurement (or layout) offers the fit again.
  const [dismissedFit, setDismissedFit] = useState<{
    layoutId: string;
    widthMm: number;
    depthMm: number;
  } | null>(null);

  // Derived, not effect-cleared: the suggestion only renders while its
  // anchors still hold, so stale state simply stops showing (and is
  // replaced on the next commit).
  const committedSuggestion =
    halfFit !== null &&
    halfFit.layoutId === activeLayoutId &&
    halfFit.baseWidth === (drawerWidth as number) &&
    halfFit.baseDepth === (drawerDepth as number) &&
    halfFit.basePitchX === gridUnitMm &&
    halfFit.basePitchY === gridUnitMmY &&
    halfFit.measuredWidthMm === measuredMm?.width &&
    halfFit.measuredDepthMm === measuredMm.depth
      ? halfFit.suggestion
      : null;

  // A drawer link fits whole units only, so the tighter fit is offered from
  // the measurement it stored, under the same anchors as a commit's offer.
  const linkOffer = useDrawerFitOfferStore((state) => state.offer);
  const clearLinkOffer = useDrawerFitOfferStore((state) => state.clear);
  const linkSuggestion =
    linkOffer !== null &&
    measuredMm !== undefined &&
    linkOffer.layoutId === activeLayoutId &&
    linkOffer.width === (drawerWidth as number) &&
    linkOffer.depth === (drawerDepth as number) &&
    linkOffer.pitchX === gridUnitMm &&
    linkOffer.pitchY === gridUnitMmY
      ? suggestionFor(
          tightestFit(measuredMm, gridUnitMm, gridUnitMmY, halfGridMode),
          drawerWidth,
          drawerDepth
        )
      : null;

  const drawerFitSuggestion = committedSuggestion ?? linkSuggestion;
  const plateFollowsFit =
    (committedSuggestion !== null && halfFit?.plateFollows === true) || plateFollowsDrawer(layout);
  const fitFillsGap =
    drawerFitSuggestion !== null &&
    plateFollowsFit &&
    plateThatFillsDrawer({
      ...layout,
      drawer: {
        ...layout.drawer,
        width: drawerFitSuggestion.width,
        depth: drawerFitSuggestion.depth,
      },
    }) !== null;

  // A smaller margin can leave a bin that was grown into it past the plate.
  const writePlate = useCallback(
    (before: Layout, plate: StoredBaseplateParams) => {
      setBaseplateParams(plate);
      fitBinsToPlate(before, () => useLayoutStore.getState().layout, {
        updateBin,
        moveBinToStaging,
      });
    },
    [setBaseplateParams, updateBin, moveBinToStaging]
  );

  const drawerNoFit: DrawerNoFit | null =
    measuredMm !== undefined &&
    !fitsDrawer(tightestFit(measuredMm, gridUnitMm, gridUnitMmY, halfGridMode))
      ? {
          minWidthMm: CONSTRAINTS.GRID_MIN * gridUnitMm,
          minDepthMm: CONSTRAINTS.GRID_MIN * gridUnitMmY,
        }
      : null;

  // Measured-mm commit: record the measurement (and height) but LEAVE the grid
  // alone — resizing it silently surprised users. Instead, the tightest
  // physical fit (whole-unit, upgraded to half-units when that fits tighter and
  // half-grid is off) is offered as an opt-in suggestion the user applies from
  // the card. Height is a drawer property, not a grid-unit count, so it still
  // commits directly. So do the margins of a baseplate that follows the drawer,
  // because they move no bin.
  const handleMeasuredCommit = useCallback(
    (widthMm: number, depthMm: number, heightMm?: number) => {
      const measured: MeasuredDrawerMm = {
        width: widthMm,
        depth: depthMm,
        ...(heightMm !== undefined ? { height: heightMm } : {}),
      };
      const heightUnitsValue =
        heightMm !== undefined
          ? (measuredHeightUnits(heightMm, heightUnitMm) as HeightUnits)
          : undefined;

      const before = useLayoutStore.getState().layout;
      const plateFollows = plateFollowsDrawer(before);
      batch(() => {
        updateDrawer({
          ...(heightUnitsValue !== undefined ? { height: heightUnitsValue } : {}),
          measuredMm: measured,
        });
        const plate = plateFollows ? plateThatFillsDrawer(useLayoutStore.getState().layout) : null;
        if (plate !== null) writePlate(before, plate);
      });

      const fit = tightestFit(measured, gridUnitMm, gridUnitMmY, halfGridMode);
      const alreadyDismissed =
        dismissedFit !== null &&
        dismissedFit.layoutId === activeLayoutId &&
        dismissedFit.widthMm === widthMm &&
        dismissedFit.depthMm === depthMm;
      const suggestion = alreadyDismissed ? null : suggestionFor(fit, drawerWidth, drawerDepth);
      clearLinkOffer();

      setHalfFit(
        suggestion === null
          ? null
          : {
              suggestion,
              layoutId: activeLayoutId,
              baseWidth: drawerWidth,
              baseDepth: drawerDepth,
              basePitchX: gridUnitMm,
              basePitchY: gridUnitMmY,
              measuredWidthMm: widthMm,
              measuredDepthMm: depthMm,
              plateFollows,
            }
      );

      trackDrawerMeasuredCommitted({
        slack_width_mm: fit.plainWidth.slackMm,
        slack_depth_mm: fit.plainDepth.slackMm,
        half_fit_offered: suggestion !== null && fit.isHalf,
        has_height: heightMm !== undefined,
      });
    },
    [
      gridUnitMm,
      gridUnitMmY,
      halfGridMode,
      heightUnitMm,
      updateDrawer,
      writePlate,
      activeLayoutId,
      drawerWidth,
      drawerDepth,
      dismissedFit,
      clearLinkOffer,
    ]
  );

  const fitDrawerToMeasurement = useCallback(
    (widthMm: number, depthMm: number): boolean => {
      const measured: MeasuredDrawerMm = { width: widthMm, depth: depthMm };
      const fit = tightestFit(measured, gridUnitMm, gridUnitMmY, halfGridMode);
      if (!fitsDrawer(fit)) return false;

      const width = axisFits(fit.plainWidth) ? fit.plainWidth : fit.width;
      const depth = axisFits(fit.plainDepth) ? fit.plainDepth : fit.depth;
      const needsHalf = isFractional(width.units) || isFractional(depth.units);
      batch(() => {
        if (needsHalf && !halfGridMode) setHalfGridMode(true);
        updateDrawer({
          width: gridUnits(width.units),
          depth: gridUnits(depth.units),
          measuredMm: measured,
        });
      });

      const landed = useLayoutStore.getState().layout;
      const clamped = landed.drawer.width !== width.units || landed.drawer.depth !== depth.units;
      setHalfFit(null);
      setDismissedFit(null);
      let suggestion: DrawerFitSuggestion | null = null;
      if (clamped) {
        addToast(t('toast.drawerSizeLimitedByShape'), 'info');
        clearLinkOffer();
      } else {
        suggestion = suggestionFor(fit, landed.drawer.width, landed.drawer.depth);
        useDrawerFitOfferStore.getState().offerFor(activeLayoutId, landed);
      }

      trackDrawerMeasuredCommitted({
        slack_width_mm: width.slackMm,
        slack_depth_mm: depth.slackMm,
        half_fit_offered: suggestion !== null && fit.isHalf,
        has_height: false,
      });
      return true;
    },
    [
      gridUnitMm,
      gridUnitMmY,
      halfGridMode,
      setHalfGridMode,
      updateDrawer,
      activeLayoutId,
      addToast,
      t,
      clearLinkOffer,
    ]
  );

  const acceptDrawerFitSuggestion = useCallback(() => {
    if (drawerFitSuggestion === null) return;
    if (drawerFitSuggestion.isHalf) setHalfGridMode(true);
    const before = useLayoutStore.getState().layout;
    batch(() => {
      updateDrawer({ width: drawerFitSuggestion.width, depth: drawerFitSuggestion.depth });
      const after = useLayoutStore.getState().layout;
      const fitted =
        (plateFollowsFit ? plateThatFillsDrawer(after) : null) ?? paddingThatFitsDrawer(after);
      if (fitted !== null) writePlate(before, fitted);
    });
    // A custom shape floors the size, so the fit may land clamped —
    // say so instead of dismissing the card as if the fit applied.
    const landed = useLayoutStore.getState().layout.drawer;
    if (landed.width !== drawerFitSuggestion.width || landed.depth !== drawerFitSuggestion.depth) {
      addToast(t('toast.drawerSizeLimitedByShape'), 'info');
    }
    setHalfFit(null);
    clearLinkOffer();
    trackDrawerHalfFitSuggestion('accepted');
  }, [
    drawerFitSuggestion,
    plateFollowsFit,
    setHalfGridMode,
    updateDrawer,
    writePlate,
    addToast,
    t,
    clearLinkOffer,
  ]);

  const dismissDrawerFitSuggestion = useCallback(() => {
    setHalfFit(null);
    clearLinkOffer();
    if (measuredMm !== undefined) {
      setDismissedFit({
        layoutId: activeLayoutId,
        widthMm: measuredMm.width,
        depthMm: measuredMm.depth,
      });
    }
    trackDrawerHalfFitSuggestion('dismissed');
  }, [measuredMm, activeLayoutId, clearLinkOffer]);

  const clearMeasurement = useCallback(() => {
    batch(() => updateDrawer({ measuredMm: null }));
    setHalfFit(null);
    setDismissedFit(null);
    clearLinkOffer();
    trackDrawerMeasurementCleared();
  }, [updateDrawer, clearLinkOffer]);

  return {
    drawerFitSuggestion,
    fitFillsGap,
    drawerNoFit,
    handleMeasuredCommit,
    fitDrawerToMeasurement,
    acceptDrawerFitSuggestion,
    dismissDrawerFitSuggestion,
    clearMeasurement,
  };
}
