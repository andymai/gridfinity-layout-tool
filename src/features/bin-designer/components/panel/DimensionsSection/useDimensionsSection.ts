import { useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesignerStore } from '@/features/bin-designer/store';
import {
  DESIGNER_CONSTRAINTS,
  hasPatternSizeLimit,
  maxBinSide,
  minHeightUnits,
} from '@/features/bin-designer/constants';
import type { BinParams } from '@/features/bin-designer/types';
import { binInteriorDimensions } from '@/shared/utils/interiorDimensions';
import { isFractional } from '@/core/constants';
import { useTranslation } from '@/i18n';
import { trackSizeEdit } from '@/shared/analytics/posthog/editorEvents';

const SIZE_FIELDS = {
  width: 'width',
  depth: 'depth',
  height: 'height',
  extraWallHeightMm: 'extra_wall_height',
} as const;

export function useDimensionsSection() {
  const {
    width,
    depth,
    height,
    extraWallHeightMm,
    fractionalEdgeX,
    fractionalEdgeY,
    baseHalfSockets,
    baseSpacer,
    baseTile,
    baseStyle,
    gridUnitMm,
    gridUnitMmY,
    heightUnitMm,
    halfGridMode,
    patternLimited,
    setParam,
    setParams,
    toggleHalfGridMode,
  } = useDesignerStore(
    useShallow((s) => ({
      width: s.params.width,
      depth: s.params.depth,
      height: s.params.height,
      extraWallHeightMm: s.params.extraWallHeightMm ?? 0,
      fractionalEdgeX: s.params.fractionalEdgeX,
      fractionalEdgeY: s.params.fractionalEdgeY,
      baseHalfSockets: s.params.base.halfSockets,
      baseSpacer: s.params.base.spacer,
      baseTile: s.params.base.tile === true,
      baseStyle: s.params.base.style,
      gridUnitMm: s.params.gridUnitMm,
      gridUnitMmY: s.params.gridUnitMmY,
      heightUnitMm: s.params.heightUnitMm,
      halfGridMode: s.ui.halfGridMode,
      patternLimited: hasPatternSizeLimit(s.params) || s.ui.shapeEditorOpen,
      setParam: s.setParam,
      setParams: s.setParams,
      toggleHalfGridMode: s.toggleHalfGridMode,
    }))
  );
  const interior = useDesignerStore(useShallow((s) => binInteriorDimensions(s.params)));
  const t = useTranslation();

  const dimensionStep = halfGridMode ? 0.5 : 1;
  // The typed-input floor follows the mode, which keeps the native step base
  // whole in whole-unit mode. The minus button reaches `dimensionFloor` (0.5)
  // on both axes regardless: stepping down from 1 lands on 0.5 and switches
  // the mode on, so the smallest bin is reachable without knowing the
  // checkbox exists.
  const minWidth = halfGridMode ? DESIGNER_CONSTRAINTS.MIN_DIMENSION : 1;
  const minDepth = halfGridMode ? DESIGNER_CONSTRAINTS.MIN_DIMENSION : 1;
  const dimensionFloor = DESIGNER_CONSTRAINTS.MIN_DIMENSION;
  // A spacer is floorless, so it may go down to 1u — but only an
  // EFFECTIVE one, hence the style: the flag is inert on a flat base.
  const minHeight = minHeightUnits(
    { spacer: baseSpacer, tile: baseTile, style: baseStyle },
    heightUnitMm
  );

  const sideCap = patternLimited
    ? DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION
    : DESIGNER_CONSTRAINTS.MAX_DIMENSION;
  // Whole units in whole-unit mode, so stepping never lands on a half unit; but
  // never below a value the bin already holds legally.
  const sideMax = (current: number, other: number): number =>
    Math.max(
      maxBinSide(other, sideCap, dimensionStep),
      Math.min(current, maxBinSide(other, sideCap))
    );
  const maxWidth = sideMax(width, depth);
  const maxDepth = sideMax(depth, width);
  const sizeLimitHint = patternLimited
    ? t('binDesigner.size.cappedByPattern', { max: DESIGNER_CONSTRAINTS.MAX_PATTERN_DIMENSION })
    : maxWidth < sideCap || maxDepth < sideCap
      ? t('binDesigner.size.cappedByFootprint', { max: DESIGNER_CONSTRAINTS.MAX_FOOTPRINT })
      : undefined;

  const widthMm = width * gridUnitMm;
  const depthMm = depth * (gridUnitMmY ?? gridUnitMm);
  const heightMm = height * heightUnitMm;

  const stepDimension = useCallback(
    (key: 'width' | 'depth', current: number, delta: number, max: number) => {
      const next = current + delta * dimensionStep;
      const clamped = Math.min(max, Math.max(DESIGNER_CONSTRAINTS.MIN_DIMENSION, next));
      if (isFractional(clamped) && !halfGridMode) toggleHalfGridMode();
      setParam(key, clamped);
    },
    [dimensionStep, halfGridMode, toggleHalfGridMode, setParam]
  );

  const handleWidthStep = useCallback(
    (delta: number) => {
      trackSizeEdit('designer', 'width', 'by_button');
      stepDimension('width', width, delta, maxWidth);
    },
    [stepDimension, width, maxWidth]
  );

  const handleDepthStep = useCallback(
    (delta: number) => {
      trackSizeEdit('designer', 'depth', 'by_button');
      stepDimension('depth', depth, delta, maxDepth);
    },
    [stepDimension, depth, maxDepth]
  );

  const handleHeightStep = useCallback(
    (delta: number) => {
      trackSizeEdit('designer', 'height', 'by_button');
      const next = height + delta * DESIGNER_CONSTRAINTS.HEIGHT_STEP;
      const clamped = Math.min(DESIGNER_CONSTRAINTS.MAX_HEIGHT, Math.max(minHeight, next));
      setParam('height', clamped);
    },
    [height, minHeight, setParam]
  );

  const handleExtraWallHeightStep = useCallback(
    (delta: number) => {
      trackSizeEdit('designer', 'extra_wall_height', 'by_button');
      const next = extraWallHeightMm + delta * DESIGNER_CONSTRAINTS.EXTRA_WALL_HEIGHT_STEP;
      const clamped = Math.min(
        DESIGNER_CONSTRAINTS.MAX_EXTRA_WALL_HEIGHT,
        Math.max(DESIGNER_CONSTRAINTS.MIN_EXTRA_WALL_HEIGHT, next)
      );
      setParam('extraWallHeightMm', clamped);
    },
    [extraWallHeightMm, setParam]
  );

  const handleSwapDimensions = useCallback(() => {
    // Transpose the grid: the half-foot edge preference must travel with its
    // axis, else swapping a 2.5×1 'left' bin would silently move the half foot.
    setParams({
      width: depth,
      depth: width,
      fractionalEdgeX: fractionalEdgeY,
      fractionalEdgeY: fractionalEdgeX,
    });
  }, [width, depth, fractionalEdgeX, fractionalEdgeY, setParams]);

  const handleTypedSize = useCallback(
    (key: keyof typeof SIZE_FIELDS, value: number) => {
      trackSizeEdit('designer', SIZE_FIELDS[key], 'in_field');
      if ((key === 'width' || key === 'depth') && isFractional(value) && !halfGridMode) {
        toggleHalfGridMode();
      }
      setParam(key, value);
    },
    [halfGridMode, toggleHalfGridMode, setParam]
  );

  const handleFractionalEdgeChange = useCallback(
    (axis: 'x' | 'y', position: 'start' | 'end') => {
      // Deliberately choosing the edge marks it manual, so the drawer-mismatch
      // warning stops nagging about an intentional override.
      const patch: Partial<BinParams> =
        axis === 'x'
          ? { fractionalEdgeX: position, fractionalEdgeManualX: true }
          : { fractionalEdgeY: position, fractionalEdgeManualY: true };
      setParams(patch);
    },
    [setParams]
  );

  return {
    state: {
      width,
      depth,
      height,
      extraWallHeightMm,
      widthMm,
      depthMm,
      heightMm,
      heightUnitMm,
      interior,
      halfGridMode,
      dimensionStep,
      dimensionFloor,
      minWidth,
      minDepth,
      maxWidth,
      maxDepth,
      sizeLimitHint,
      minHeight,
      // A base-only bin's wall is 0 and its real height comes from `assembledHeight`, so
      // `height` drives nothing. Showing a stepper that moves an inert number
      // would read as a broken control.
      heightApplies: !baseTile,
      fractionalEdgeX,
      fractionalEdgeY,
      // Half-sockets mode decomposes every cell into uniform 0.5u feet, so there
      // is no single half foot to reposition — hide the edge controls then.
      hasFractionalWidth: isFractional(width) && !baseHalfSockets,
      hasFractionalDepth: isFractional(depth) && !baseHalfSockets,
    },
    handlers: {
      setParam: handleTypedSize,
      handleWidthStep,
      handleDepthStep,
      handleHeightStep,
      handleExtraWallHeightStep,
      handleSwapDimensions,
      toggleHalfGridMode,
      handleFractionalEdgeChange,
    },
    t,
  };
}
