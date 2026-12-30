/**
 * The opt-in grid fit offered after a measured-mm drawer commit or a drawer
 * link. The grid itself never resizes here.
 */
import { useCallback, useMemo } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { batch } from '@/core/cqrs';
import { useLayoutStore, useToastStore } from '@/core/store';
import { useDrawerFitOfferStore } from '@/core/store/drawerFitOffer';
import type { DismissedDrawerFit } from '@/core/store/drawerFitOffer';
import type { Mutations } from '@/shared/contexts';
import { CONSTRAINTS, isFractional, maxLayerHeight, wholeLayerHeight } from '@/core/constants';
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
import { effectiveGridUnitMmY, gridUnits, heightUnits } from '@/core/types';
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
  updateLayer: Mutations['updateLayer'];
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

function wasDismissed(
  dismissed: DismissedDrawerFit | null,
  layoutId: string,
  measured: MeasuredDrawerMm
): boolean {
  return (
    dismissed !== null &&
    dismissed.layoutId === layoutId &&
    dismissed.widthMm === measured.width &&
    dismissed.depthMm === measured.depth
  );
}

export function useDrawerFitSuggestion({
  updateDrawer,
  updateLayer,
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

  const offer = useDrawerFitOfferStore((state) => state.offer);
  const dismissed = useDrawerFitOfferStore((state) => state.dismissed);

  // Derived, not effect-cleared: a layout switch, a stepper edit, a drag of the
  // edge or a new pitch hides the card, and Undo of it brings the card back.
  const isOffered =
    offer !== null &&
    measuredMm !== undefined &&
    offer.layoutId === activeLayoutId &&
    offer.width === (drawerWidth as number) &&
    offer.depth === (drawerDepth as number) &&
    offer.pitchX === gridUnitMm &&
    offer.pitchY === gridUnitMmY &&
    !wasDismissed(dismissed, activeLayoutId, measuredMm);
  const drawerFitSuggestion = useMemo(
    () =>
      isOffered
        ? suggestionFor(
            tightestFit(measuredMm, gridUnitMm, gridUnitMmY, halfGridMode),
            drawerWidth,
            drawerDepth
          )
        : null,
    [isOffered, measuredMm, gridUnitMm, gridUnitMmY, halfGridMode, drawerWidth, drawerDepth]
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
      const quiet = wasDismissed(dismissed, activeLayoutId, measured);
      if (quiet) useDrawerFitOfferStore.getState().clear();
      else useDrawerFitOfferStore.getState().offerFor(activeLayoutId, layout);
      const suggestion = quiet ? null : suggestionFor(fit, drawerWidth, drawerDepth);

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
      layout,
      activeLayoutId,
      drawerWidth,
      drawerDepth,
      dismissed,
    ]
  );

  const fitDrawerToMeasurement = useCallback(
    (widthMm: number, depthMm: number, heightMm?: number): boolean => {
      const measured: MeasuredDrawerMm = {
        width: widthMm,
        depth: depthMm,
        ...(heightMm !== undefined ? { height: heightMm } : {}),
      };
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
          ...(heightMm !== undefined
            ? { height: measuredHeightUnits(heightMm, heightUnitMm) as HeightUnits }
            : {}),
          measuredMm: measured,
        });
        // A bin takes its layer's height, so on a layer above the new drawer
        // height no drawn bin would land.
        const { layers, drawer } = useLayoutStore.getState().layout;
        for (const layer of layers) {
          if (layer.height > maxLayerHeight(drawer.height)) {
            updateLayer(layer.id, {
              height: heightUnits(wholeLayerHeight(layer.height, drawer.height)),
            });
          }
        }
      });

      const landed = useLayoutStore.getState().layout;
      const clamped = landed.drawer.width !== width.units || landed.drawer.depth !== depth.units;
      useDrawerFitOfferStore.getState().forget();
      let suggestion: DrawerFitSuggestion | null = null;
      if (clamped) {
        addToast(t('toast.drawerSizeLimitedByShape'), 'info');
      } else {
        suggestion = suggestionFor(fit, landed.drawer.width, landed.drawer.depth);
        useDrawerFitOfferStore.getState().offerFor(activeLayoutId, landed);
      }

      trackDrawerMeasuredCommitted({
        slack_width_mm: width.slackMm,
        slack_depth_mm: depth.slackMm,
        half_fit_offered: suggestion !== null && fit.isHalf,
        has_height: heightMm !== undefined,
      });
      return true;
    },
    [
      gridUnitMm,
      gridUnitMmY,
      heightUnitMm,
      halfGridMode,
      setHalfGridMode,
      updateDrawer,
      updateLayer,
      activeLayoutId,
      addToast,
      t,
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
      useDrawerFitOfferStore.getState().clear();
    }
    trackDrawerHalfFitSuggestion('accepted');
  }, [drawerFitSuggestion, setHalfGridMode, updateDrawer, changeDrawer, addToast, t]);

  const dismissDrawerFitSuggestion = useCallback(() => {
    if (measuredMm !== undefined) {
      useDrawerFitOfferStore.getState().dismiss(activeLayoutId, measuredMm);
    }
    trackDrawerHalfFitSuggestion('dismissed');
  }, [measuredMm, activeLayoutId]);

  const clearMeasurement = useCallback(() => {
    changeDrawer(() => updateDrawer({ measuredMm: null }));
    useDrawerFitOfferStore.getState().forget();
    trackDrawerMeasurementCleared();
  }, [updateDrawer, changeDrawer]);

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
