import React, { useCallback, useMemo } from 'react';
import { useViewStore } from '@/core/store/view';
import { useSettingsStore } from '@/core/store/settings';
import type { Layout } from '@/core/types';
import { PRINT_SETTINGS_CONSTRAINTS } from '@/shared/printSettings';
import { trackEvent } from '@/shared/analytics/posthog';
import { IconButton } from '@/design-system';
import { SettingsRow } from '@/shared/components/SettingsRow';
import { DeferredNumberInput } from '@/shared/components/DeferredNumberInput';
import { useTranslation } from '@/i18n';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { usePrintList } from '@/features/print-export/hooks/usePrintList';
import type { UseCopyBinListReturn } from '@/features/print-export/hooks/useCopyBinList';
import {
  CategoryDots,
  PrintedMark,
  PrintListEmpty,
  PrintListSummary,
  RowStatusIcons,
  RowWarnings,
  SplitIcon,
} from '@/features/print-export/components';
import { SplitPreview } from '../../Print/SplitPreview';
import { formatPieceSize } from '@/features/print-export/utils/split';
import { getLinkedBins } from '@/features/design-linking/domain/linkageQueries';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { LayoutTip } from '@/shared/components/LayoutTip';
import { AppSplitModeControl } from '@/shared/components/AppSplitModeControl';

interface BinListSectionProps {
  readonly layout: Layout;
  // The panel holds this state, because the section unmounts while the panel is
  // collapsed or shows the history.
  readonly printListExpanded: boolean;
  readonly setPrintListExpanded: (expanded: boolean) => void;
  readonly expandedSplitRow: number | null;
  readonly setExpandedSplitRow: (row: number | null) => void;
  readonly copied: UseCopyBinListReturn['copied'];
  readonly copyBinList: UseCopyBinListReturn['copyBinList'];
}

export function BinListSection({
  layout,
  printListExpanded,
  setPrintListExpanded,
  expandedSplitRow,
  setExpandedSplitRow,
  copied,
  copyBinList,
}: BinListSectionProps) {
  const t = useTranslation();
  const setLayoutExportOpen = useViewStore((state) => state.setLayoutExportOpen);

  const printList = usePrintList();

  // Only bins linked to a saved design have printable geometry, so the layout
  // 3D export is offered only when at least one exists.
  const linkedBinCount = useMemo(() => getLinkedBins(layout.bins).length, [layout.bins]);

  // Shared nozzle size — drives both the print-time estimate and connector scaling.
  const nozzleSizeMm = useSettingsStore((s) => s.settings.printSettings.nozzleSizeMm);
  const handleNozzleChange = useCallback((value: number) => {
    const current = useSettingsStore.getState().settings.printSettings;
    useSettingsStore.getState().updateSetting('printSettings', { ...current, nozzleSizeMm: value });
  }, []);

  return (
    <div data-print-list>
      <StickyGroupHeader
        variant="band"
        title={t('rightPanel.binList')}
        expanded={printListExpanded}
        onExpandedChange={setPrintListExpanded}
        badge={printList.rows.length > 0 ? String(printList.totalBins) : undefined}
        tip={<LayoutTip tip="binList" feature={t('rightPanel.binList')} />}
        actions={
          printList.rows.length > 0 ? (
            <div className="flex items-center gap-1">
              {/* Copy button */}
              <IconButton
                size="sm"
                touchTarget={false}
                onClick={() => void copyBinList(printList.rows, layout)}
                title={t('rightPanel.copyForSpreadsheet')}
                aria-label={t('rightPanel.copyForSpreadsheet')}
              >
                {copied ? (
                  <svg
                    className="w-4 h-4 text-success"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    {ICON_PATHS.check.map((d) => (
                      <path
                        key={d}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d={d}
                      />
                    ))}
                  </svg>
                ) : (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    {ICON_PATHS.duplicate.map((d) => (
                      <path
                        key={d}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d={d}
                      />
                    ))}
                  </svg>
                )}
              </IconButton>
              {/* Export entire layout (linked bins + baseplate) as a ZIP */}
              {linkedBinCount > 0 && (
                <IconButton
                  size="sm"
                  touchTarget={false}
                  onClick={() => {
                    trackEvent('ui.modalOpen', {
                      modal: 'layoutExport',
                      source: 'binList',
                    });
                    setLayoutExportOpen(true);
                  }}
                  title={t('layoutExport.button')}
                  aria-label={t('layoutExport.button')}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    {ICON_PATHS.download.map((d) => (
                      <path
                        key={d}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d={d}
                      />
                    ))}
                  </svg>
                </IconButton>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="flex flex-col">
          <div>
            {printList.rows.length === 0 ? (
              <PrintListEmpty />
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-surface-elevated">
                  <tr>
                    <th className="pl-4 pr-2 py-2 whitespace-nowrap text-left font-medium sticky top-0 text-content-secondary bg-surface-elevated">
                      {t('common.size')}
                    </th>
                    <th
                      className="px-2 py-2 whitespace-nowrap text-left font-medium sticky top-0 text-content-secondary bg-surface-elevated"
                      title={t('common.height')}
                    >
                      H
                    </th>
                    <th
                      className="px-2 py-2 whitespace-nowrap text-right font-medium sticky top-0 text-content-secondary bg-surface-elevated"
                      title={t('common.quantity')}
                    >
                      {t('rightPanel.qtyAbbrev')}
                    </th>
                    {printList.hasAnySplits && (
                      <th
                        className="px-2 py-2 whitespace-nowrap text-right font-medium sticky top-0 text-content-secondary bg-surface-elevated"
                        title={t('rightPanel.piecesAfterSplit')}
                      >
                        {t('rightPanel.pcsAbbrev')}
                      </th>
                    )}
                    <th
                      className="pl-2 pr-4 py-2 whitespace-nowrap text-right font-medium sticky top-0 text-content-secondary bg-surface-elevated"
                      title={t('rightPanel.filamentMeters')}
                    >
                      {t('common.labelWithUnit', {
                        label: t('rightPanel.filamentAbbrev'),
                        unit: 'm',
                      })}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {printList.rows.map((row, index) => {
                    const isExpanded = expandedSplitRow === index;
                    const [w, d] = row.size.split('×').map(Number);
                    const activateRow = () => {
                      printList.selectBinsByRow(row);
                      if (row.needsSplit) {
                        setExpandedSplitRow(isExpanded ? null : index);
                      }
                    };

                    return (
                      <React.Fragment
                        key={`${row.size}-${row.height}-${row.labels.join(',')}-${index}`}
                      >
                        <tr
                          tabIndex={0}
                          aria-expanded={row.needsSplit ? isExpanded : undefined}
                          className={`transition-colors hover:bg-surface-hover cursor-pointer focus-visible:outline-none focus-visible:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${isExpanded ? '' : 'border-b border-stroke-subtle'}`}
                          onClick={activateRow}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              activateRow();
                            }
                          }}
                        >
                          {/* w-full + max-w-0 gives this column the width the
                                      others leave, so a label truncates at the H column. */}
                          <td className="w-full max-w-0 pl-4 pr-2 py-2 align-top text-content">
                            <div className="flex flex-col gap-0.5">
                              <span className="inline-flex items-center gap-1.5">
                                <CategoryDots
                                  categoryIds={row.categoryIds}
                                  categories={layout.categories}
                                  className="inline-flex gap-0.5"
                                  dotClassName="w-2.5 h-2.5 rounded-full"
                                  moreClassName="text-micro text-content-tertiary"
                                />
                                {row.size}
                                {row.needsSplit && (
                                  <SplitIcon
                                    expanded={isExpanded}
                                    className="w-3.5 h-3.5 text-warning"
                                    label={t('grid.clickToSeeSplitPreview')}
                                  />
                                )}
                              </span>
                              {(row.labels[0] ||
                                row.notes ||
                                (row.customProperties &&
                                  Object.keys(row.customProperties).length > 0)) && (
                                <span className="flex items-center gap-1">
                                  {row.labels[0] && (
                                    <span
                                      className="min-w-0 text-xs truncate text-content-tertiary"
                                      title={row.labels[0]}
                                    >
                                      {row.labels[0]}
                                    </span>
                                  )}
                                  <RowStatusIcons
                                    row={row}
                                    iconClassName="w-3 h-3 text-content-tertiary"
                                  />
                                </span>
                              )}
                              {(row.labelPlateCount ?? 0) > 0 && (
                                <span
                                  className="inline-flex items-center gap-1 text-micro text-content-tertiary"
                                  title={t('print.row.labelPlates', {
                                    count: row.labelPlateCount ?? 0,
                                  })}
                                  aria-label={t('print.row.labelPlates', {
                                    count: row.labelPlateCount ?? 0,
                                  })}
                                >
                                  <svg
                                    className="w-3 h-3 flex-shrink-0"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    aria-hidden="true"
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      strokeWidth={2}
                                      d="M5 8h14a2 2 0 012 2v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4a2 2 0 012-2z"
                                    />
                                  </svg>
                                  {row.labelPlateCount}
                                </span>
                              )}
                              <RowWarnings row={row} className="text-micro text-warning" />
                              <span className="-ml-1.5">
                                <PrintedMark
                                  printed={row.printedCount ?? 0}
                                  total={row.binCount}
                                  onToggle={() => printList.togglePrinted(row)}
                                />
                              </span>
                            </div>
                          </td>
                          <td className="px-2 py-2 align-top text-content-tertiary">
                            {row.height}u
                          </td>
                          <td className="px-2 py-2 align-top text-right text-content">
                            {row.binCount}
                          </td>
                          {printList.hasAnySplits && (
                            <td className="px-2 py-2 align-top text-right text-content">
                              {row.totalPieces}
                            </td>
                          )}
                          <td className="pl-2 pr-4 py-2 align-top text-right text-content-tertiary">
                            {row.filament}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-surface-elevated">
                            <td
                              colSpan={printList.hasAnySplits ? 5 : 4}
                              className="px-4 py-3 border-b border-stroke-subtle"
                            >
                              <div className="flex items-start gap-4">
                                <SplitPreview
                                  width={w}
                                  depth={d}
                                  pieces={row.pieces}
                                  layout={row.pieceLayout}
                                />
                                <div className="text-xs text-content-secondary">
                                  <div className="font-medium mb-1">
                                    {t('rightPanel.splitIntoPieces', {
                                      count: row.totalPieces,
                                    })}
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
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {printList.rows.length > 0 && (
            <div className="px-4 py-2 border-t border-stroke-subtle">
              <SettingsRow
                label={t('settings.nozzleSize')}
                htmlFor="rightPanelNozzle"
                info={t('rightPanel.nozzleSizeTooltip')}
                unit="mm"
              >
                <DeferredNumberInput
                  id="rightPanelNozzle"
                  value={nozzleSizeMm}
                  onChange={handleNozzleChange}
                  min={PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_MIN}
                  max={PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_MAX}
                  step={PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_STEP}
                  className="input w-14 py-0.5 px-1 text-xs text-right"
                  aria-label={t('settings.nozzleSize')}
                />
              </SettingsRow>
            </div>
          )}
          {printList.hasAnySplits && (
            <div className="px-4 py-2 border-t border-stroke-subtle">
              <AppSplitModeControl withHint={false} />
            </div>
          )}
          {printList.rows.length > 0 && (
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
            />
          )}
        </div>
      </StickyGroupHeader>
    </div>
  );
}
