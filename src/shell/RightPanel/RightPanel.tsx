import { Suspense, useEffect, useState, useRef, useCallback } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { rightPanelHidden, useViewStore } from '@/core/store/view';
import { Button, IconButton } from '@/design-system';
import { ConfirmDialog } from '@/shared/components';
import { useTranslation } from '@/i18n';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { getGridBins } from '@/shared/utils';
import {
  useBinInspector,
  SingleBinInspector,
  MultiBinInspector,
  EmptyState,
} from '@/features/bin-inspector';
import { PanelSection } from '@/shared/components/PanelSection';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';
import { useCopyBinList } from '@/features/print-export/hooks/useCopyBinList';
import { BinListSection } from './BinListSection';

// Lazy load SnapshotHistory — only loaded when History tab is selected
const SnapshotHistory = lazyWithRetry(() =>
  import('@/features/snapshots').then(namedExport('SnapshotHistory'))
);

export function RightPanel() {
  const t = useTranslation();
  const [printListExpanded, setPrintListExpanded] = useState(true);
  const { copied, copyBinList } = useCopyBinList();
  const [expandedSplitRow, setExpandedSplitRow] = useState<number | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleScroll = useCallback(() => {
    if (scrollRef.current) {
      setIsScrolled(scrollRef.current.scrollTop > 0);
    }
  }, []);

  const { collapsed, docked, toggle, activeTab, setActiveTab } = useViewStore(
    useShallow((state) => ({
      collapsed: rightPanelHidden(state),
      docked: state.rightPanelYielded,
      toggle: state.toggleRightPanel,
      activeTab: state.rightPanelTab,
      setActiveTab: state.setRightPanelTab,
    }))
  );
  // Each new panel starts on the inspector.
  useEffect(() => () => setActiveTab('inspector'), [setActiveTab]);

  // Use shared inspector hook
  const inspector = useBinInspector();
  const {
    isMultiSelect,
    bin,
    layout,
    deleteConfirmState,
    confirmDelete,
    cancelDelete,
    clearSelection,
  } = inspector;

  const hasPlacedBins = getGridBins(layout.bins).length > 0;

  if (collapsed) {
    return (
      <aside
        data-inspector
        className="flex-shrink-0 flex flex-col transition-all duration-200 ease-in-out bg-surface-secondary border-l border-stroke-subtle"
        style={{ width: '48px' }}
      >
        <div className="flex flex-col items-center py-2">
          <IconButton
            size="sm"
            touchTarget={false}
            onClick={toggle}
            title={docked ? t('askAi.showInspector') : t('rightPanel.expandPanel')}
            aria-label={docked ? t('askAi.showInspector') : t('rightPanel.expandRightPanel')}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {ICON_PATHS.chevronDoubleLeft.map((d) => (
                <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
              ))}
            </svg>
          </IconButton>
        </div>
      </aside>
    );
  }

  const collapseButton = (
    <IconButton
      size="sm"
      touchTarget={false}
      onClick={toggle}
      className="flex-shrink-0 h-8 w-8 text-content-tertiary"
      title={t('rightPanel.collapsePanel')}
      aria-label={t('rightPanel.collapseRightPanel')}
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        {ICON_PATHS.chevronDoubleRight.map((d) => (
          <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
        ))}
      </svg>
    </IconButton>
  );

  return (
    <aside
      data-inspector
      className="flex-shrink-0 flex flex-col h-full overflow-hidden transition-all duration-200 ease-in-out bg-surface-secondary border-l border-stroke-subtle animate-fade-in"
      style={{ width: '288px' }}
    >
      {/* Header with tabs */}
      <div
        className={`flex flex-col h-[47px] border-b border-stroke-subtle transition-shadow duration-200 ${
          isScrolled ? 'shadow-elevated' : ''
        }`}
      >
        <div className="flex items-center gap-3 px-4 h-full">
          {collapseButton}
          <div className="flex gap-1" role="tablist">
            <Button
              variant="ghost"
              size="sm"
              id="tab-inspector"
              role="tab"
              aria-selected={activeTab === 'inspector'}
              aria-controls="tabpanel-inspector"
              className={`text-xs font-semibold rounded hover:bg-transparent ${
                activeTab === 'inspector'
                  ? 'text-accent bg-accent-muted'
                  : 'text-content-tertiary hover:text-content-secondary'
              }`}
              onClick={() => setActiveTab('inspector')}
            >
              {t('rightPanel.inspector')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              id="tab-history"
              role="tab"
              aria-selected={activeTab === 'history'}
              aria-controls="tabpanel-history"
              className={`text-xs font-semibold rounded hover:bg-transparent ${
                activeTab === 'history'
                  ? 'text-accent bg-accent-muted'
                  : 'text-content-tertiary hover:text-content-secondary'
              }`}
              onClick={() => setActiveTab('history')}
            >
              {t('rightPanel.historyTab')}
            </Button>
          </div>
        </div>
      </div>

      {/* Scrollable content area */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto scrollbar-thin flex flex-col min-h-0"
      >
        {activeTab === 'history' && (
          <div id="tabpanel-history" role="tabpanel" aria-labelledby="tab-history">
            <Suspense
              fallback={
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin w-5 h-5 border-2 border-accent border-t-transparent rounded-full" />
                </div>
              }
            >
              <SnapshotHistory />
            </Suspense>
          </div>
        )}

        {activeTab === 'inspector' && (
          <div id="tabpanel-inspector" role="tabpanel" aria-labelledby="tab-inspector">
            <StickyGroupHeader
              variant="band"
              title={
                isMultiSelect
                  ? t('rightPanel.multiSelection')
                  : bin
                    ? t('rightPanel.binProperties')
                    : t('rightPanel.selection')
              }
            >
              <PanelSection>
                {isMultiSelect ? (
                  <MultiBinInspector
                    inspector={inspector}
                    variant="desktop"
                    onClose={clearSelection}
                  />
                ) : bin ? (
                  <SingleBinInspector
                    inspector={inspector}
                    variant="desktop"
                    onClose={clearSelection}
                  />
                ) : (
                  <EmptyState variant="desktop" compact={hasPlacedBins} />
                )}
              </PanelSection>
            </StickyGroupHeader>

            <BinListSection
              layout={layout}
              printListExpanded={printListExpanded}
              setPrintListExpanded={setPrintListExpanded}
              expandedSplitRow={expandedSplitRow}
              setExpandedSplitRow={setExpandedSplitRow}
              copied={copied}
              copyBinList={copyBinList}
            />
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={deleteConfirmState !== null}
        title={deleteConfirmState?.title || ''}
        message={deleteConfirmState?.message || ''}
        confirmText={t('common.delete')}
        destructive
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
      />
    </aside>
  );
}
