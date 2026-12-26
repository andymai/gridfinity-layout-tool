import type { BedCapacity } from '@/core/constants';
import { useTranslation } from '@/i18n';
import { AskAiLink } from '@/shared/components/AskAiLink';

interface SplitWarningProps {
  binWidth: number;
  binDepth: number;
  maxGridUnits: BedCapacity;
  gridUnitMm: number;
  gridUnitMmY: number;
  printBedSize: number;
  printBedDepth: number;
  /** How far the body reaches past the footprint across each axis, in mm. */
  overhangMm?: { width: number; depth: number };
  /** Compact mode shows less detail (for mobile) */
  compact?: boolean;
}

/**
 * Small visual showing how a bin compares to max print bed size.
 * Shows print bed outline with bin overlaid, scaled proportionally.
 * Supports rectangular (asymmetric) print beds.
 */
function PrintBedIndicator({
  binWidthMm,
  binDepthMm,
  maxUnits,
  gridUnitMm,
  gridUnitMmY,
  printBedWidth,
  printBedDepth,
}: {
  binWidthMm: number;
  binDepthMm: number;
  maxUnits: { width: number; depth: number };
  gridUnitMm: number;
  gridUnitMmY: number;
  printBedWidth: number;
  printBedDepth: number;
}) {
  const t = useTranslation();
  const size = 64;
  const padding = 4;
  const innerSize = size - padding * 2;

  // Scale: fit the larger bed dimension into innerSize
  const maxBedDim = Math.max(printBedWidth, printBedDepth);
  const scale = innerSize / maxBedDim;

  // Bed dimensions scaled
  const bedW = printBedWidth * scale;
  const bedD = printBedDepth * scale;

  // Max printable area
  const maxWidthMm = maxUnits.width * gridUnitMm;
  const maxDepthMm = maxUnits.depth * gridUnitMmY;

  const isAsymmetric = printBedWidth !== printBedDepth;
  const bedLabel = isAsymmetric ? `${printBedWidth}×${printBedDepth}mm` : `${printBedWidth}mm`;

  return (
    <div
      className="relative flex-shrink-0"
      style={{ width: size, height: size }}
      title={t('inspector.split.limitTitle', {
        bedWidth: printBedWidth,
        bedDepth: printBedDepth,
        maxWidth: maxUnits.width,
        maxDepth: maxUnits.depth,
      })}
    >
      {/* Print bed outline */}
      <div
        className="absolute border-2 border-dashed border-stroke rounded-sm"
        style={{
          left: padding,
          bottom: padding,
          width: Math.min(bedW, innerSize),
          height: Math.min(bedD, innerSize),
        }}
      />

      {/* Max printable zone */}
      <div
        className="absolute bg-success/10 border border-success/30 rounded-sm"
        style={{
          left: padding,
          bottom: padding,
          width: Math.min(maxWidthMm * scale, innerSize),
          height: Math.min(maxDepthMm * scale, innerSize),
        }}
      />

      {/* Bin overlay (shows overflow) */}
      <div
        className="absolute bg-warning/30 border-2 border-warning rounded-sm"
        style={{
          left: padding,
          bottom: padding,
          width: Math.min(binWidthMm * scale, innerSize + padding),
          height: Math.min(binDepthMm * scale, innerSize + padding),
        }}
      />

      {/* Label */}
      <div className="absolute bottom-0 right-0 text-micro text-content-disabled px-0.5">
        {bedLabel}
      </div>
    </div>
  );
}

/**
 * Warning indicator when bin exceeds print bed size and needs splitting, or
 * prints in one piece because its design turns splitting off.
 * Shows both a visual indicator and text explanation.
 */
export function SplitWarning({
  binWidth,
  binDepth,
  maxGridUnits,
  gridUnitMm,
  gridUnitMmY,
  printBedSize,
  printBedDepth,
  overhangMm,
  compact = false,
}: SplitWarningProps) {
  const t = useTranslation();
  // A lean is a computed length, so it carries more decimals than a reader wants.
  const tenths = (sizeMm: number): number => Math.round(sizeMm * 10) / 10;
  const partWidthMm = tenths(binWidth * gridUnitMm + (overhangMm?.width ?? 0));
  const partDepthMm = tenths(binDepth * gridUnitMmY + (overhangMm?.depth ?? 0));
  const { keptWhole, slanted } = maxGridUnits;
  const needsSplit = binWidth > maxGridUnits.width || binDepth > maxGridUnits.depth;
  const pieces = maxGridUnits.pieces
    ? maxGridUnits.pieces.widths.length * maxGridUnits.pieces.depths.length
    : Math.ceil(binWidth / maxGridUnits.width) * Math.ceil(binDepth / maxGridUnits.depth);

  if (!needsSplit && !keptWhole) {
    // Show success state - bin fits print bed
    return (
      <div className="flex items-center gap-2 p-2 rounded-lg bg-surface-elevated">
        <svg
          className="w-4 h-4 text-success flex-shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
        <span className="text-xs text-content-tertiary">
          {maxGridUnits.diagonal
            ? t('inspector.fitsPrintBedDiagonally', { binWidth, binDepth })
            : t('inspector.fitsPrintBedDimensions', {
                binWidth,
                binDepth,
                max: `${maxGridUnits.width}×${maxGridUnits.depth}`,
              })}
        </span>
      </div>
    );
  }

  // Warning state - bin exceeds print bed
  if (compact) {
    return (
      <div className="flex items-center gap-2 p-3 rounded-lg bg-warning-muted border border-warning text-warning">
        <svg
          className="w-5 h-5 flex-shrink-0"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
          />
        </svg>
        <span className="text-sm">
          {keptWhole
            ? t('grid.exceedsPrintSizeWhole')
            : t('inspector.split.piecesNeeded', { count: pieces })}
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 p-3 rounded-lg bg-warning-muted border border-warning text-warning text-sm">
      <PrintBedIndicator
        binWidthMm={partWidthMm}
        binDepthMm={partDepthMm}
        maxUnits={keptWhole ?? maxGridUnits}
        gridUnitMm={gridUnitMm}
        gridUnitMmY={gridUnitMmY}
        printBedWidth={printBedSize}
        printBedDepth={printBedDepth}
      />
      <div className="flex-1">
        <div className="flex items-center gap-1.5 mb-1">
          <svg
            className="w-4 h-4 flex-shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
          <span className="font-medium">{t('inspector.split.title')}</span>
        </div>
        {slanted ? (
          <>
            <p className="text-xs opacity-80">
              {t('binDesigner.printFit.slantTooLarge', {
                width: printBedSize,
                depth: printBedDepth,
              })}
            </p>
            <p className="mt-1 text-xs opacity-80">
              {t('binDesigner.printFit.slantTooLargeDetail')}
            </p>
          </>
        ) : (
          <p className="text-xs opacity-80">
            {t(keptWhole ? 'inspector.split.wholeMessage' : 'inspector.split.message', {
              widthMm: partWidthMm,
              depthMm: partDepthMm,
              bedSize: `${printBedSize}×${printBedDepth}`,
            })}
          </p>
        )}
        <AskAiLink
          question={t('askAi.problem.binOverBed', {
            widthMm: partWidthMm,
            depthMm: partDepthMm,
            bedSize: `${printBedSize} × ${printBedDepth}`,
          })}
          className="-ml-1.5 mt-1"
        />
      </div>
    </div>
  );
}
