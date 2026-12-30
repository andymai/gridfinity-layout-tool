import React, { useState } from 'react';
import { useCopyBinList } from '@/features/print-export/hooks/useCopyBinList';
import { usePrintList } from '@/features/print-export/hooks/usePrintList';
import { useLayoutStore } from '@/core/store';
import {
  CategoryDots,
  PrintedMark,
  PrintListEmpty,
  PrintListSummary,
  RowStatusIcons,
  RowWarnings,
  SplitIcon,
} from '@/features/print-export/components';
import { SplitPreview } from '@/shell/Print/SplitPreview';
import { formatPieceSize } from '@/features/print-export/utils/split';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { AppSplitModeControl } from '@/shared/components/AppSplitModeControl';

/**
 * Mobile-optimized print list matching desktop functionality.
 * Features: expandable split previews, filament per row, notes indicator,
 * click to select bins, sort/filter controls.
 */
export function MobilePrintList() {
  const t = useTranslation();
  const [expandedRow, setExpandedRow] = useState<number | null>(null);

  const printList = usePrintList();
  const layout = useLayoutStore((state) => state.layout);
  const { copied, copyBinList } = useCopyBinList();

  if (printList.rows.length === 0) {
    return <PrintListEmpty compact />;
  }

  return (
    <div className="pb-4">
      {/* Header with action buttons */}
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm text-content-tertiary">
          {t('mobile.printList.summary', {
            bins: t('print.summary.bins', { count: printList.totalBins }),
            pieces: t('mobile.printList.pieces', { count: printList.totalPieces }),
          })}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void copyBinList(printList.rows, layout)}
            className="gap-1.5"
          >
            {copied ? (
              <>
                <svg
                  className="w-4 h-4 text-success"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                {t('mobile.printList.copied')}
              </>
            ) : (
              <>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                  />
                </svg>
                {t('common.copy')}
              </>
            )}
          </Button>
        </div>
      </div>

      {printList.hasAnySplits && (
        <div className="mb-3">
          <AppSplitModeControl withHint={false} />
        </div>
      )}

      {/* Print list items */}
      <div className="space-y-2">
        {printList.rows.map((row, index) => {
          const isExpanded = expandedRow === index;
          const [w, d] = row.size.split('×').map(Number);

          return (
            <React.Fragment key={`${row.size}-${row.height}-${row.labels.join(',')}-${index}`}>
              <div
                className="p-3 rounded-lg bg-surface-elevated cursor-pointer active:bg-surface-hover"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    printList.selectBinsByRow(row);
                    if (row.needsSplit) {
                      setExpandedRow(isExpanded ? null : index);
                    }
                  }
                }}
                onClick={() => {
                  // Select bins on click
                  printList.selectBinsByRow(row);
                  // Toggle split preview if needed
                  if (row.needsSplit) {
                    setExpandedRow(isExpanded ? null : index);
                  }
                }}
              >
                <div className="flex items-start gap-3">
                  <CategoryDots
                    categoryIds={row.categoryIds}
                    categories={layout.categories}
                    className="flex gap-1 pt-0.5"
                    dotClassName="w-3.5 h-3.5 rounded"
                    moreClassName="text-xs text-content-disabled"
                  />

                  {/* Size, height, labels */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-content">{row.size}</span>
                      <span className="text-sm text-content-tertiary">{row.height}u</span>
                      {row.needsSplit && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs bg-warning-muted text-warning">
                          {t('mobile.printList.split')}
                          <SplitIcon expanded={isExpanded} className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                    {/* Label and notes/properties indicators */}
                    {(row.labels[0] ||
                      row.notes ||
                      (row.customProperties && Object.keys(row.customProperties).length > 0)) && (
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {row.labels[0] && (
                          <span className="text-sm truncate text-content-tertiary">
                            {row.labels[0]}
                          </span>
                        )}
                        <RowStatusIcons
                          row={row}
                          iconClassName="w-3.5 h-3.5 text-content-disabled"
                        />
                      </div>
                    )}
                  </div>

                  {/* Count and filament */}
                  <div className="text-right flex-shrink-0">
                    <span className="font-semibold text-content">×{row.binCount}</span>
                    {row.needsSplit && (
                      <div className="text-xs text-content-tertiary">
                        {t('mobile.printList.pieces', { count: row.totalPieces })}
                      </div>
                    )}
                    <div className="text-xs text-content-disabled mt-0.5">~{row.filament}m</div>
                    {(row.labelPlateCount ?? 0) > 0 && (
                      <div className="text-xs text-content-disabled mt-0.5">
                        {t('print.row.labelPlates', { count: row.labelPlateCount ?? 0 })}
                      </div>
                    )}
                    <div className="mt-0.5 -mr-1.5">
                      <PrintedMark
                        printed={row.printedCount ?? 0}
                        total={row.binCount}
                        onToggle={() => printList.togglePrinted(row)}
                      />
                    </div>
                  </div>
                </div>

                <RowWarnings row={row} className="text-xs text-warning mt-1 break-words" />

                {/* Expandable split preview */}
                {isExpanded && row.needsSplit && (
                  <div className="mt-3 pt-3 border-t border-stroke-subtle">
                    <div className="flex items-start gap-4">
                      <SplitPreview
                        width={w}
                        depth={d}
                        pieces={row.pieces}
                        layout={row.pieceLayout}
                        cellSize={14}
                      />
                      <div className="text-xs text-content-secondary flex-1">
                        <div className="font-medium mb-1">
                          {t('mobile.printList.splitInto', { count: row.totalPieces })}
                        </div>
                        {row.pieces.map((piece) => (
                          <div
                            key={`${piece.width}x${piece.depth}`}
                            className="text-content-tertiary"
                          >
                            {piece.count}× {formatPieceSize(piece.width)}×
                            {formatPieceSize(piece.depth)}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>

      {/* Summary footer */}
      <div className="mt-4">
        <PrintListSummary
          totalBins={printList.totalBins}
          binsToPrint={printList.binsToPrint}
          totalPieces={printList.totalPieces}
          totalFilament={printList.totalFilament}
          totalCost={printList.totalCost}
          totalPrintTimeHours={printList.totalPrintTimeHours}
          spoolPercentage={printList.spoolPercentage}
          spoolEstimate={printList.spoolEstimate}
          hasAnySplits={printList.hasAnySplits}
          totalLabelPlates={printList.totalLabelPlates}
          labelPlateWidthSummary={printList.labelPlateWidthSummary}
          compact
        />
      </div>
    </div>
  );
}
