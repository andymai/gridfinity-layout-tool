/**
 * The opt-in grid fit offered after a measured-mm drawer commit or a drawer
 * link. Owns the suggestion and its dismissal memory; the grid itself never
 * resizes here.
 */
import { useState, useCallback, useMemo } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { batch } from '@/core/cqrs';
import { useLayoutStore, useToastStore } from '@/core/store';
import { useDrawerFitOfferStore } from '@/core/store/drawerFitOffer';
import type { Mutations } from '@/shared/contexts';
import { CONSTRAINTS, isFractional } from '@/core/constants';
import { axisFits, fitsDrawer, measuredHeightUnits, tightestFit } from '@/shared/utils/drawerFit';
import type { TightestFit } from '@/shared/utils/drawerFit';
import { fitPaddingToDrawer, plateDrawerOverflow } from '@/shared/utils/fitPaddingToDrawer';
import { plateMeetsDrawer, plateThatFillsDrawer } from '@/shared/utils/plateInDrawer';
import type { DrawerChange } from './useDrawerChange';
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
  drawerChange: DrawerChange;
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

/** False for a grid that takes the whole drawer, because then there is no gap to fill. */
function plateFillsAfter(layout: Layout, { width, depth }: DrawerFitSuggestion): boolean {
  const fitted = { ...layout, drawer: { ...layout.drawer, width, depth } };
  const plate = plateThatFillsDrawer(fitted);
  return plate !== null && plateMeetsDrawer({ ...fitted, baseplateParams: plate });
}

export function useDrawerFitSuggestion({
  updateDrawer,
  drawerChange: { plateFollows, changeDrawer },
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

  const offered = committedSuggestion ?? linkSuggestion;
  // Undo of an accepted fit leaves half-grid mode on, so the card must not offer to turn it on.
  const drawerFitSuggestion = useMemo(
    () => (offered?.isHalf === true && halfGridMode ? { ...offered, isHalf: false } : offered),
    [offered, halfGridMode]
  );
  const fitFillsGap =
    drawerFitSuggestion !== null && plateFollows && plateFillsAfter(layout, drawerFitSuggestion);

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
  // commits directly. So do the margins of a baseplate that follows the drawer.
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

      changeDrawer(() =>
        updateDrawer({
          ...(heightUnitsValue !== undefined ? { height: heightUnitsValue } : {}),
          measuredMm: measured,
        })
      );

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
      changeDrawer,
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
    changeDrawer(
      () => updateDrawer({ width: drawerFitSuggestion.width, depth: drawerFitSuggestion.depth }),
      paddingThatFitsDrawer
    );
    // A custom shape floors the size, so the fit may land clamped —
    // say so instead of dismissing the card as if the fit applied.
    const landed = useLayoutStore.getState().layout.drawer;
    // Otherwise the offer stays, hidden by its anchors, so that Undo brings the card back.
    if (landed.width !== drawerFitSuggestion.width || landed.depth !== drawerFitSuggestion.depth) {
      addToast(t('toast.drawerSizeLimitedByShape'), 'info');
      setHalfFit(null);
      clearLinkOffer();
    }
    trackDrawerHalfFitSuggestion('accepted');
  }, [
    drawerFitSuggestion,
    setHalfGridMode,
    updateDrawer,
    changeDrawer,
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
    changeDrawer(() => updateDrawer({ measuredMm: null }));
    setHalfFit(null);
    setDismissedFit(null);
    clearLinkOffer();
    trackDrawerMeasurementCleared();
  }, [updateDrawer, changeDrawer, clearLinkOffer]);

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
