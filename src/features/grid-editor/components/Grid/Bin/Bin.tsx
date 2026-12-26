import { memo, useState, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLayoutStore, useInteractionStore, useSettingsStore } from '@/core/store';
import { useBinPulsing } from '@/core/store/binPulse';
import { useResponsive } from '@/shared/hooks';
import { useTranslation } from '@/i18n';
import { getCellSizeY, DEFAULT_CATEGORY_COLOR } from '@/core/constants';
import { effectiveGridUnitMmY } from '@/core/types';
import { getBinTextColors, getBinPatternColor } from '@/shared/utils';
import { isBinLocked } from '@/shared/utils/binLocation';
import { formatHeightUnits } from '@/shared/utils/heightUnits';
import { getRestingStack, getUnevenlySupported } from '@/shared/utils/restingStack';
import { getSlantIssues } from '@/shared/utils/slantRow';
import { placedSlant } from '@/shared/utils/placedSlant';
import { useLinkedRiseKey } from '@/shared/hooks/useLinkedRiseKey';
import { getCategoryPatternIndex, getCategoryPatternStyle } from './categoryPatterns';
import { ResizeHandles } from '../ResizeHandles';
import { calculateBinLayout } from './calculateBinLayout';
import { calculateBinText } from './calculateBinText';
import { BinBadge } from './BinBadge';
import { BinCornerBadges } from './BinCornerBadges';
import { BinOverhangExtension } from './BinOverhangExtension';
import { BinShapeFill } from '@/shared/components/BinShapeFill';
import { binVisualStyles } from './binVisualStyles';
import { binShapeOutline } from '@/shared/utils/binShapeOutline';
import { ICON_PATHS, WARNING_ICON } from './binConstants';
import type { BinProps } from './binPropsAreEqual';
import { binPropsAreEqual } from './binPropsAreEqual';
import { useBinHighlighting } from './useBinHighlighting';
import { useBinBedFit } from './useBinBedFit';
import { BinOverBedChip } from './BinOverBedChip';
import { useBinSelection } from './useBinSelection';
import { useBinPointerInteraction } from './useBinPointerInteraction';

export type { BinProps } from './binPropsAreEqual';

/**
 * Single bin with selection ring and resize handles.
 * Features improved selection states with glow effect and refined handles.
 */
function BinComponent({
  bin,
  category,
  drawer,
  cellSize,
  gap = 1,
  isGhost,
  isSelected,
  onStartDrag,
  onStartResize,
}: BinProps) {
  const t = useTranslation();
  const { isTouchDevice } = useResponsive();

  const {
    selectedBinIds,
    focusedBinId,
    setSelectedBin,
    toggleSelection,
    setFocusedBin,
    showQuickLabel,
  } = useBinSelection();

  const interaction = useInteractionStore((state) => state.interaction);

  const {
    isCategoryHighlighted,
    isAnyCategoryHighlighted,
    isRowColHighlighted,
    isAnyRowColHighlighted,
  } = useBinHighlighting({
    binX: bin.x,
    binY: bin.y,
    binWidth: bin.width,
    binDepth: bin.depth,
    categoryId: bin.category,
  });

  const { gridUnitMm, gridUnitMmY } = useLayoutStore(
    useShallow((state) => ({
      gridUnitMm: state.layout.gridUnitMm,
      gridUnitMmY: effectiveGridUnitMmY(state.layout),
    }))
  );

  const cellSizeY = getCellSizeY(cellSize, gridUnitMm, gridUnitMmY);

  const {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleContextMenu,
    handleResizePointerDown,
  } = useBinPointerInteraction({
    binId: bin.id,
    isGhost,
    isSelected,
    onStartDrag,
    onStartResize,
    setSelectedBin,
    toggleSelection,
    showQuickLabel,
  });

  // Hover state for ghost handles (desktop only)
  const [isHovered, setIsHovered] = useState(false);

  const isBeingDragged = interaction?.type === 'drag' && interaction.binIds.includes(bin.id);
  const isFocused = focusedBinId === bin.id;

  // Hide resize handles during multi-select
  const isMultiSelect = selectedBinIds.length > 1;

  const bedFit = useBinBedFit(bin);
  const riseKey = useLinkedRiseKey();
  const restingZ = useLayoutStore(
    (state) =>
      getRestingStack(state.layout.bins, state.layout.layers, riseKey).bins.get(bin.id)?.zStart ?? 0
  );
  const unevenlySupported = useLayoutStore((state) =>
    getUnevenlySupported(
      state.layout.bins,
      getRestingStack(state.layout.bins, state.layout.layers, riseKey)
    ).has(bin.id)
  );
  const restingHeight = formatHeightUnits(restingZ);
  const slantSide = useLayoutStore((s) => (isGhost ? null : placedSlant(bin, s.layout)?.plan.side));
  const pulsing = useBinPulsing(bin.id) && !isGhost;
  const slantNeedsAttention = useLayoutStore(
    (state) => !isGhost && getSlantIssues(state.layout, riseKey).has(bin.id)
  );

  // All heavy grid positioning and pixel sizing calculations are memoized together
  // to prevent recalculation when only UI state (hover, focus, etc.) changes.
  const layoutCalcs = useMemo(
    () =>
      calculateBinLayout({
        binX: bin.x,
        binY: bin.y,
        binWidth: bin.width,
        binDepth: bin.depth,
        drawerWidth: drawer.width,
        drawerDepth: drawer.depth,
        fractionalEdgeX: drawer.fractionalEdgeX,
        fractionalEdgeY: drawer.fractionalEdgeY,
        cellSize,
        cellSizeY,
        gap,
      }),
    [
      bin.x,
      bin.y,
      bin.width,
      bin.depth,
      drawer.width,
      drawer.depth,
      drawer.fractionalEdgeX,
      drawer.fractionalEdgeY,
      cellSize,
      cellSizeY,
      gap,
    ]
  );

  // Destructure memoized values for readability
  const {
    dimensionsText,
    gridCol,
    gridColSpan,
    gridRowStart,
    gridRowSpan,
    binPixelWidth,
    binPixelHeight,
    needsCustomSizing,
    offsetX,
    offsetY,
  } = layoutCalcs;

  // A custom shape draws its own outline, and its label and badges sit in its
  // largest rectangle, which can be smaller than the bin's box.
  const shape = useMemo(() => binShapeOutline(bin), [bin]);
  const contentWidth = (shape?.content.width ?? 100) / 100;
  const contentDepth = (shape?.content.height ?? 100) / 100;
  const contentPixelMin = Math.min(binPixelWidth * contentWidth, binPixelHeight * contentDepth);

  const hasNotes = bin.notes.trim().length > 0;
  const hasCustomProps =
    bin.customProperties !== undefined && Object.keys(bin.customProperties).length > 0;
  const hasLinkedDesign = !!bin.linkedDesignId;
  const hasMetadata = hasNotes || hasCustomProps;
  const isLocked = isBinLocked(bin);

  // Memoize font size and label visibility calculations
  const textCalcs = useMemo(
    () =>
      calculateBinText({
        binPixelMin: contentPixelMin,
        binPixelWidth: binPixelWidth * contentWidth,
        binPixelHeight: binPixelHeight * contentDepth,
        binDepth: bin.depth * contentDepth,
        binWidth: bin.width * contentWidth,
        label: bin.label,
        dimensionsText,
      }),
    [
      contentPixelMin,
      binPixelWidth,
      binPixelHeight,
      contentWidth,
      contentDepth,
      bin.depth,
      bin.width,
      bin.label,
      dimensionsText,
    ]
  );

  const {
    shouldRotate,
    primaryFontSize,
    secondaryFontSize,
    showLabel,
    primaryText,
    secondaryText,
    letterSpacing,
  } = textCalcs;

  const restingTitle = unevenlySupported
    ? t('grid.unevenSupportTitle', { height: restingHeight })
    : restingZ > 0
      ? t('grid.restsAtTitle', { height: restingHeight })
      : '';
  const binTitle =
    [bin.label !== '' ? `${dimensionsText} - ${bin.label}` : '', restingTitle]
      .filter(Boolean)
      .join('\n') || undefined;

  // Visibility thresholds (depends on isGhost which changes frequently)
  const showAnyText = contentPixelMin >= 24 && !isGhost;
  // Badges need more space than text - hide on very small bins, use smaller icons on medium bins
  const showBadges = contentPixelMin >= 36 && !isGhost;
  const useSmallBadges = contentPixelMin < 56;

  const bgColor = category?.color || DEFAULT_CATEGORY_COLOR;
  const textColors = getBinTextColors(bgColor);

  // Accessibility: distinguish categories by a per-category texture, not color
  // alone. Applied as a background-image layer on the fill so labels stay above.
  const distinguishByPattern = useSettingsStore(
    (state) => state.settings.distinguishCategoriesByPattern
  );
  const categoryId = category?.id;
  const categoryPattern = useMemo(() => {
    if (!distinguishByPattern || isGhost || categoryId === undefined) return null;
    return getCategoryPatternStyle(
      getCategoryPatternIndex(categoryId),
      getBinPatternColor(bgColor)
    );
  }, [distinguishByPattern, isGhost, categoryId, bgColor]);

  const visualStyles = binVisualStyles({
    isGhost,
    isSelected,
    isFocused,
    isHovered,
    isBeingDragged,
    isCategoryHighlighted,
    isRowColHighlighted,
    isAnyCategoryHighlighted,
    isAnyRowColHighlighted,
  });
  const shapeStroke = visualStyles.shapeStroke;

  const binContent = (
    <>
      {restingZ > 0 && !isGhost && (
        <div
          data-testid="resting-badge"
          className="absolute top-0.5 right-0.5 px-1 py-px rounded-sm flex items-center gap-0.5 pointer-events-none bg-surface/80 text-micro font-medium tabular-nums"
          style={{
            color: unevenlySupported ? 'var(--color-warning)' : 'var(--text-tertiary)',
            boxShadow: 'var(--shadow-sm)',
          }}
          aria-hidden="true"
        >
          {unevenlySupported && <span>{WARNING_ICON}</span>}
          <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d={ICON_PATHS.tallArrow} clipRule="evenodd" />
          </svg>
          <span>{t('grid.restsAtBadge', { height: restingHeight })}</span>
        </div>
      )}

      {showBadges && (
        <BinCornerBadges
          small={useSmallBadges}
          locked={isLocked}
          printed={bin.printed === true}
          slantSide={slantSide}
          slantAttention={slantNeedsAttention}
        />
      )}

      {hasMetadata && showBadges && (
        <div className="absolute bottom-0.5 left-0.5 flex items-center gap-0.5 pointer-events-none">
          {hasNotes && (
            <BinBadge
              small={useSmallBadges}
              label={t('grid.hasNotesAriaLabel')}
              path={ICON_PATHS.notes}
            />
          )}
          {hasCustomProps && (
            <BinBadge
              small={useSmallBadges}
              label={t('grid.hasCustomPropertiesAriaLabel')}
              path={ICON_PATHS.tag}
            />
          )}
        </div>
      )}

      {hasLinkedDesign && showBadges && (
        <div
          className="absolute bottom-0.5 right-0.5 pointer-events-none"
          title={t('grid.hasLinkedDesign')}
        >
          <BinBadge
            small={useSmallBadges}
            label={t('grid.hasLinkedDesign')}
            path={ICON_PATHS.link}
            colorClass="text-accent"
          />
        </div>
      )}

      {/* Adaptive label system: primary text (label or dimensions) + optional secondary */}
      {showAnyText && (
        <div
          className="text-center pointer-events-none select-none flex flex-col items-center justify-center px-1"
          style={{
            transform: shouldRotate ? 'rotate(-90deg)' : 'none',
            width: shouldRotate ? `${(bin.depth / bin.width) * 90}%` : 'auto',
          }}
        >
          {/* Primary text (label if set, otherwise dimensions) */}
          <div
            className="flex items-center justify-center gap-0.5 leading-tight whitespace-nowrap font-mono"
            style={{
              color: textColors.primary,
              fontSize: `${primaryFontSize}px`,
              fontWeight: showLabel ? 500 : 600,
              textShadow: `0 1px 2px ${textColors.shadow}`,
              letterSpacing,
            }}
          >
            {primaryText}
            {/* Split badge (only when dimensions are primary) */}
            {!showLabel && bedFit !== 'fits' && (
              <BinOverBedChip
                bedFit={bedFit}
                fontSize={Math.round(secondaryFontSize * 0.9)}
                className="ml-0.5"
              />
            )}
          </div>
          {/* Secondary text (dimensions when label is primary) */}
          {secondaryText && (
            <div
              className="leading-tight font-mono"
              style={{
                color: textColors.secondary,
                fontSize: `${secondaryFontSize}px`,
                fontWeight: 'normal',
                textShadow: `0 1px 1px ${textColors.shadow}`,
                marginTop: 1,
              }}
            >
              {secondaryText}
              {bedFit !== 'fits' && (
                <BinOverBedChip
                  bedFit={bedFit}
                  fontSize={secondaryFontSize}
                  iconOnly
                  className="ml-1"
                />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );

  return (
    <div
      data-bin-id={bin.id}
      className={`relative flex flex-col items-center justify-center ${
        isSelected && !isGhost ? 'animate-settle-in' : ''
      }`}
      style={{
        gridColumn: `${gridCol} / span ${gridColSpan}`,
        gridRow: `${gridRowStart} / span ${gridRowSpan}`,
        // Only transition visual properties, not positioning (causes bounce on grid line crossing)
        transition: 'opacity 150ms, box-shadow 150ms, transform 150ms',
        // Override size and position when drawer has fractional dimensions (different row/column sizes)
        ...(needsCustomSizing
          ? {
              width: binPixelWidth,
              height: binPixelHeight,
              marginLeft: offsetX,
              marginTop: offsetY,
            }
          : {}),
        backgroundColor: shape ? 'transparent' : bgColor,
        ...(shape ? {} : (categoryPattern ?? {})),
        borderRadius: 'var(--radius-sm)',
        border: shape || isSelected ? 'none' : '1px solid var(--border-on-color)',
        cursor: isGhost ? 'default' : 'grab',
        touchAction: 'none',
        WebkitTouchCallout: 'none',
        WebkitUserSelect: 'none',
        userSelect: 'none',
        pointerEvents: shape || isGhost || isBeingDragged ? 'none' : 'auto',
        opacity: visualStyles.opacity,
        zIndex: visualStyles.zIndex,
        boxShadow: shape ? 'none' : visualStyles.boxShadow,
        transform: visualStyles.transform,
        // Allow resize handles to extend outside bin (text constrained by whitespace-nowrap and sizing)
        overflow: 'visible',
        minWidth: 0,
        minHeight: 0,
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onContextMenu={handleContextMenu}
      onDoubleClick={(e) => {
        if (isGhost) return;
        e.preventDefault();
        e.stopPropagation();
        // Select the bin if not selected and show quick label popover
        if (!isSelected) {
          setSelectedBin(bin.id);
        }
        showQuickLabel(bin.id);
      }}
      onMouseEnter={() => !isTouchDevice && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => !isGhost && setFocusedBin(bin.id)}
      onBlur={() => isFocused && setFocusedBin(null)}
      role="button"
      aria-label={
        t('grid.bin.ariaLabel', { width: bin.width, depth: bin.depth }) +
        (bin.label !== '' ? t('grid.bin.ariaLabelLabeled', { label: bin.label }) : '') +
        (category ? t('grid.bin.ariaLabelCategory', { category: category.name }) : '') +
        (restingZ > 0 ? t('grid.bin.ariaLabelRestsAt', { height: restingHeight }) : '') +
        (unevenlySupported ? t('grid.bin.ariaLabelUneven') : '') +
        (isLocked ? t('grid.bin.ariaLabelLocked') : '') +
        (slantSide
          ? t('grid.bin.ariaLabelSlant', { side: t(`binDesigner.overhang.side.${slantSide}`) })
          : '') +
        (slantNeedsAttention ? t('grid.bin.ariaLabelSlantIssue') : '')
      }
      aria-pressed={isSelected}
      tabIndex={isGhost ? -1 : 0}
      title={isGhost ? undefined : binTitle}
    >
      {shape && (
        <BinShapeFill
          shape={shape}
          color={bgColor}
          patternStyle={categoryPattern}
          stroke={shapeStroke.stroke}
          strokeWidth={shapeStroke.width}
          glow={shapeStroke.glow}
          interactive={!isGhost && !isBeingDragged}
          pulse={pulsing}
        />
      )}
      {pulsing && !shape && (
        <div
          aria-hidden="true"
          data-bin-pulse
          className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] animate-bin-pulse"
        />
      )}

      {/* Overhang extension — drawn behind the bin's own fill so only the
          extended slice shows; never affects the interactive box. */}
      {!isGhost && (
        <BinOverhangExtension
          bin={bin}
          drawer={drawer}
          cellSize={cellSize}
          cellSizeY={cellSizeY}
          gap={gap}
          color={bgColor}
          patternStyle={categoryPattern}
          showSocketEdge={isSelected || isHovered}
          socketEdgeColor={textColors.secondary}
        />
      )}

      {shape ? (
        <div className="flex flex-col items-center justify-center" style={shape.contentBox}>
          {binContent}
        </div>
      ) : (
        binContent
      )}

      {/* Resize handles - only for single selected bin, not during multi-select */}
      {/* Touch targets are 44px (Apple HIG minimum) with smaller visual indicators */}
      {/* Handles automatically position externally for bins with width≤1 OR depth≤1 */}
      {isSelected &&
        !isGhost &&
        !isLocked &&
        !shape &&
        !isMultiSelect &&
        (!interaction ||
          (interaction.type === 'resize' && interaction.binIds.includes(bin.id))) && (
          <ResizeHandles
            binWidth={bin.width}
            binDepth={bin.depth}
            variant="primary"
            onResizePointerDown={handleResizePointerDown}
          />
        )}

      {/* Ghost resize handles - show on hover when nothing is selected (desktop only) */}
      {/* Hidden when any bins are selected to avoid interfering with multi-selection clicks */}
      {!isSelected &&
        !isGhost &&
        !isLocked &&
        !shape &&
        isHovered &&
        !isTouchDevice &&
        !interaction &&
        selectedBinIds.length === 0 && (
          <ResizeHandles
            binWidth={bin.width}
            binDepth={bin.depth}
            variant="ghost"
            onResizePointerDown={handleResizePointerDown}
          />
        )}
    </div>
  );
}

export const Bin = memo(BinComponent, binPropsAreEqual);
