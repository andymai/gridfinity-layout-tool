import { useId, useState, useRef, useCallback, useEffect, Suspense } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { leftPanelHidden, useViewStore } from '@/core/store/view';
import { useDrawerCeiling } from '@/shared/hooks/useDrawerCeiling';
import { useDrawerSettings } from '@/shared/hooks/useDrawerSettings';
import { DrawerShapeSection } from '@/features/drawer-shape';
import { CONSTRAINTS } from '@/core/constants';
import { Button, IconButton, SidePanel, Stepper } from '@/design-system';
import { ActiveLayerPanel } from '@/features/layers/components/ActiveLayerPanel';
import { ActiveBaseplatePanel } from '@/features/baseplate/components/ActiveBaseplatePanel';
import { LayerPanel } from '@/features/layers/components/LayerPanel';
import { CategoriesPanel } from '@/features/categories/components/CategoriesPanel';
import { DeferredNumberInput } from '@/shared/components/DeferredNumberInput';
import { DrawerDimensionsSummary } from '@/shared/components/DrawerDimensionsSummary';
import { GridUnitInput } from '@/shared/components/GridUnitInput';
import { PrintBedInput } from '@/shared/components/PrintBedInput';
import { PrinterPresetSelect } from '@/shared/components/PrinterPresetSelect';
import { LoadingFallback } from '@/shared/components/LoadingFallback';
import { SettingsRow } from '@/shared/components/SettingsRow';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import { HeightUnitSolver } from '@/shared/components/HeightUnitSolver';
import { FractionalEdgeToggle } from '@/shared/components/FractionalEdgeToggle';
import { UserDock } from '@/shared/components/UserDock';
import { AttributionFooter } from '@/shared/components/AttributionFooter';
import { AboutGridfinity } from '@/shared/components/AboutGridfinity';
import { AppVersionRailButton } from '@/shared/components/AppVersionButton';
import { lazyWithRetry, namedExport } from '@/shared/utils/lazyWithRetry';
import { useTranslation, useLocale } from '@/i18n';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { LENGTH_DECIMALS, fromMm, toMm } from '@/shared/utils/lengthUnit';
import { LEARN_LINKS, learnHref } from './learnLinks';
import { useOnboarding } from '@/features/onboarding';
import { ICON_PATHS } from '@/shared/constants/iconPaths';
import { DOCS_URL } from '@/shared/constants/links';
import { helpJumpEventName } from '@/shared/help/helpJumpDispatcher';
import { useHelpJumpReady } from '@/shared/help/useHelpJumpReady';
import { PanelSection } from '@/shared/components/PanelSection';
import { StickyGroupHeader } from '@/shared/components/StickyGroupHeader';

// Lazy load modals/galleries - only loaded when opened (using lazyWithRetry for PWA resilience)
const InspirationGallery = lazyWithRetry(() =>
  import('@/features/inspiration-gallery').then(namedExport('InspirationGallery'))
);

export function Sidebar() {
  const t = useTranslation();
  const { unit: measureUnit, withUnit } = useMeasureUnit();
  const drawerHeightLabel = withUnit(t('sidebar.drawerHeight'));
  const sizeFieldId = useId();
  const { locale } = useLocale();
  const [isScrolled, setIsScrolled] = useState(false);
  const [showInspirationGallery, setShowInspirationGallery] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [gridSizeExpanded, setGridSizeExpanded] = useState(true);
  const [physicalUnitsExpanded, setPhysicalUnitsExpanded] = useState(true);
  const gridUnitFieldRef = useRef<HTMLDivElement>(null);

  const handleScroll = useCallback(() => {
    if (scrollRef.current) {
      setIsScrolled(scrollRef.current.scrollTop > 0);
    }
  }, []);

  const { collapsed, toggle } = useViewStore(
    useShallow((state) => ({
      collapsed: leftPanelHidden(state),
      toggle: state.toggleLeftPanel,
    }))
  );

  // Use consolidated drawer settings hook
  const {
    drawer,
    fractionalEdges,
    widthStep,
    depthStep,
    drawerMinWidth,
    drawerMinDepth,
    hasFractionalWidth,
    hasFractionalDepth,
    realWorldDimensions,
    measuredMm,
    plateRiseMm,
    lowProfileBase,
    drawerFitSuggestion,
    drawerNoFit,
    handleMeasuredCommit,
    acceptDrawerFitSuggestion,
    dismissDrawerFitSuggestion,
    clearMeasurement,
    gridUnitMm,
    gridUnitMmY,
    heightUnitMm,
    printBedSize,
    printBedDepth,
    maxGridUnits,
    halfGridMode,
    handleDrawerWidthChange,
    handleDrawerDepthChange,
    handleDrawerHeightChange,
    handleDrawerHeightInput,
    drawerHeightDisplayMm,
    handleDrawerWidthInput,
    handleDrawerDepthInput,
    handleFractionalEdgeChange,
    handleHalfBinToggle,
    handleGridUnitChange,
    setHeightUnitMm,
    setPrintBedSize,
    resetGridfinityStandard,
  } = useDrawerSettings();
  const drawerCeiling = useDrawerCeiling();
  const atGridfinityStandard =
    gridUnitMm === CONSTRAINTS.GRID_UNIT_MM_DEFAULT &&
    gridUnitMmY === gridUnitMm &&
    heightUnitMm === CONSTRAINTS.HEIGHT_UNIT_MM_DEFAULT;

  // Onboarding — sidebar gallery pulse for low-engagement users
  const { shouldPulseGallery, dismissGalleryPulse } = useOnboarding();

  // Help modal deep-links: expand the destination section so the highlighted
  // control is visible when the dispatcher applies its pulse. Also ensure the
  // sidebar itself is uncollapsed — a jump while the left panel is closed
  // would target an offscreen control.
  useEffect(() => {
    const ensureSidebarOpen = () => {
      const state = useViewStore.getState();
      if (leftPanelHidden(state)) state.toggleLeftPanel();
    };

    const handlers: Record<string, () => void> = {
      [helpJumpEventName('sidebar:grid-size')]: () => {
        ensureSidebarOpen();
        setGridSizeExpanded(true);
      },
      [helpJumpEventName('sidebar:physical-units')]: () => {
        ensureSidebarOpen();
        setPhysicalUnitsExpanded(true);
      },
      [helpJumpEventName('sidebar:layers')]: ensureSidebarOpen,
      [helpJumpEventName('sidebar:categories')]: ensureSidebarOpen,
    };

    for (const [name, fn] of Object.entries(handlers)) {
      window.addEventListener(name, fn);
    }
    return () => {
      for (const [name, fn] of Object.entries(handlers)) {
        window.removeEventListener(name, fn);
      }
    };
  }, []);
  // After the effect above, which adds the jump listeners.
  useHelpJumpReady('layout');

  return (
    <aside
      data-sidebar
      className="flex-shrink-0 flex flex-col transition-all duration-200 ease-in-out bg-surface-secondary border-r border-stroke-subtle"
      style={{ width: collapsed ? '48px' : '288px' }}
    >
      {collapsed ? (
        // Collapsed state - expand button at top, UserDock pinned at bottom
        <div className="flex flex-col items-center h-full py-2">
          <IconButton
            size="sm"
            touchTarget={false}
            onClick={toggle}
            title={t('sidebar.expandPanel')}
            aria-label={t('sidebar.expandLeftPanel')}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {ICON_PATHS.chevronDoubleRight.map((d) => (
                <path key={d} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
              ))}
            </svg>
          </IconButton>
          {/* One bottom-pinned group so an idle AppVersionRailButton (which
              renders null, the usual case) leaves no gap above the dock. */}
          <div className="mt-auto flex w-full flex-col items-center gap-2">
            <AppVersionRailButton />
            <div className="w-full">
              <UserDock variant="compact" />
            </div>
          </div>
        </div>
      ) : (
        // Expanded state
        <div className="flex flex-col h-full animate-fade-in">
          <div
            className={`flex items-center gap-3 px-4 h-[47px] border-b border-stroke-subtle transition-shadow duration-200 ${
              isScrolled ? 'shadow-elevated' : ''
            }`}
          >
            <h2 className="flex-1 leading-none">
              <SidePanel.Title>{t('sidebar.tools')}</SidePanel.Title>
            </h2>
            <IconButton
              size="sm"
              touchTarget={false}
              onClick={toggle}
              className="h-8 w-8 text-content-tertiary"
              title={t('sidebar.collapsePanel')}
              aria-label={t('sidebar.collapseLeftPanel')}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                {ICON_PATHS.chevronDoubleLeft.map((d) => (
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
          </div>
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="flex-1 overflow-y-auto scrollbar-thin flex flex-col"
          >
            <div data-grid-size-panel>
              <StickyGroupHeader
                variant="band"
                title={t('sidebar.gridSize')}
                docsSection="layoutGridSize"
                summary={`${drawer.width} × ${drawer.depth}u`}
                expanded={gridSizeExpanded}
                onExpandedChange={setGridSizeExpanded}
              >
                <PanelSection className="text-xs text-content-secondary space-y-2">
                  {/* Width / Depth / Height in compact grid */}
                  <div data-help-target="drawer-size" className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label
                        htmlFor={`${sizeFieldId}-width`}
                        className="block text-content-tertiary mb-1"
                        title={t('sidebar.widthStepTitle', { step: widthStep })}
                      >
                        {t('common.widthUnits')}
                      </label>
                      <Stepper
                        value={drawer.width}
                        onChange={handleDrawerWidthInput}
                        onStep={handleDrawerWidthChange}
                        min={drawerMinWidth}
                        max={CONSTRAINTS.GRID_MAX}
                        step={widthStep}
                        size="sm"
                        fullWidth
                        aria-label={t('sidebar.drawerWidthAria')}
                        id={`${sizeFieldId}-width`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`${sizeFieldId}-depth`}
                        className="block text-content-tertiary mb-1"
                        title={t('sidebar.depthStepTitle', { step: depthStep })}
                      >
                        {t('common.depthUnits')}
                      </label>
                      <Stepper
                        value={drawer.depth}
                        onChange={handleDrawerDepthInput}
                        onStep={handleDrawerDepthChange}
                        min={drawerMinDepth}
                        max={CONSTRAINTS.GRID_MAX}
                        step={depthStep}
                        size="sm"
                        fullWidth
                        aria-label={t('sidebar.drawerDepthAria')}
                        id={`${sizeFieldId}-depth`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`${sizeFieldId}-height`}
                        className="block text-content-tertiary mb-1"
                        title={drawerHeightLabel}
                      >
                        {withUnit(t('common.height'))}
                      </label>
                      <Stepper
                        value={fromMm(drawerHeightDisplayMm, measureUnit)}
                        onChange={(value) => handleDrawerHeightInput(toMm(value, measureUnit))}
                        onStep={handleDrawerHeightChange}
                        min={fromMm(heightUnitMm, measureUnit)}
                        max={fromMm(CONSTRAINTS.GRID_MAX * heightUnitMm, measureUnit)}
                        step={fromMm(heightUnitMm, measureUnit)}
                        inputDecimals={LENGTH_DECIMALS[measureUnit]}
                        size="sm"
                        fullWidth
                        aria-label={drawerHeightLabel}
                        id={`${sizeFieldId}-height`}
                      />
                    </div>
                  </div>

                  {/* Real-world drawer dimensions — click to type a measured size */}
                  <DrawerDimensionsSummary
                    measuredMm={measuredMm}
                    gridWidthMm={realWorldDimensions.width}
                    gridDepthMm={realWorldDimensions.depth}
                    gridHeightMm={realWorldDimensions.height}
                    minMm={CONSTRAINTS.MEASURED_MM_MIN}
                    maxMm={CONSTRAINTS.MEASURED_MM_MAX}
                    minHeightMm={CONSTRAINTS.MIN_LAYER_HEIGHT * heightUnitMm}
                    maxHeightMm={CONSTRAINTS.GRID_MAX * heightUnitMm}
                    onCommit={handleMeasuredCommit}
                    suggestion={drawerFitSuggestion}
                    noFit={drawerNoFit}
                    onAcceptSuggestion={acceptDrawerFitSuggestion}
                    onDismissSuggestion={dismissDrawerFitSuggestion}
                    onClearMeasurement={clearMeasurement}
                    ceiling={drawerCeiling}
                  />

                  {/* Half-bin mode toggle */}
                  <div className="pt-2">
                    <FeatureToggle
                      label={t('sidebar.halfBinMode')}
                      checked={halfGridMode}
                      onChange={handleHalfBinToggle}
                      info={t('sidebar.halfBinTooltip')}
                      shortcut="H"
                      ariaLabel={t('sidebar.toggleHalfBinMode')}
                      helpTarget="half-bin-mode"
                    />
                  </div>

                  {/* Fractional edge position toggles - only shown when dimensions are fractional */}
                  {(hasFractionalWidth || hasFractionalDepth) && (
                    <div className="pt-2 space-y-1.5">
                      <div className="text-content-tertiary text-micro mb-1">
                        {t('sidebar.halfUnitEdgePosition')}
                      </div>
                      {hasFractionalWidth && (
                        <FractionalEdgeToggle
                          axis="x"
                          label={t('common.width')}
                          value={fractionalEdges.x}
                          onChange={handleFractionalEdgeChange}
                          startTitle={t('sidebar.halfBinLeft')}
                          startLabel={t('sidebar.left')}
                          endTitle={t('sidebar.halfBinRight')}
                          endLabel={t('sidebar.right')}
                        />
                      )}
                      {hasFractionalDepth && (
                        <FractionalEdgeToggle
                          axis="y"
                          label={t('common.depth')}
                          value={fractionalEdges.y}
                          onChange={handleFractionalEdgeChange}
                          startTitle={t('sidebar.halfBinBottom')}
                          startLabel={t('sidebar.bottom')}
                          endTitle={t('sidebar.halfBinTop')}
                          endLabel={t('sidebar.top')}
                        />
                      )}
                    </div>
                  )}

                  {/* Non-rectangular drawer shape (issue #2528) */}
                  <DrawerShapeSection />
                  <MoreDisclosure className="mt-2" label={t('stackSolver.title')}>
                    <HeightUnitSolver
                      heightUnitMm={heightUnitMm}
                      ceilingMm={measuredMm?.height}
                      plateRiseMm={plateRiseMm}
                      lowProfileBase={lowProfileBase}
                    />
                  </MoreDisclosure>
                </PanelSection>
              </StickyGroupHeader>
            </div>

            <div data-active-layer-panel className="border-b border-stroke-subtle">
              <ActiveLayerPanel />
            </div>

            <div data-layers-panel data-help-target="layers-panel">
              <LayerPanel />
            </div>
            <div data-categories-panel data-help-target="categories-panel">
              <CategoriesPanel />
            </div>

            <div data-units-panel>
              <StickyGroupHeader
                variant="band"
                title={t('common.physicalUnits')}
                docsSection="layoutPhysicalUnits"
                expanded={physicalUnitsExpanded}
                onExpandedChange={setPhysicalUnitsExpanded}
              >
                <PanelSection className="text-xs text-content-secondary space-y-2">
                  <div data-help-target="grid-unit" ref={gridUnitFieldRef}>
                    <SettingsRow
                      label={t('sidebar.gridUnit')}
                      htmlFor="gridUnit"
                      info={t('sidebar.gridUnitTooltip')}
                      unit="mm"
                    >
                      <GridUnitInput
                        id="gridUnit"
                        x={gridUnitMm}
                        y={gridUnitMmY}
                        onChange={handleGridUnitChange}
                        variant="compact"
                      />
                    </SettingsRow>
                  </div>
                  <div data-help-target="height-unit">
                    <SettingsRow
                      label={t('sidebar.heightUnit')}
                      htmlFor="heightUnit"
                      info={t('sidebar.heightUnitTooltip')}
                      unit="mm"
                    >
                      <DeferredNumberInput
                        id="heightUnit"
                        value={heightUnitMm}
                        onChange={setHeightUnitMm}
                        min={CONSTRAINTS.HEIGHT_UNIT_MM_MIN}
                        max={CONSTRAINTS.HEIGHT_UNIT_MM_MAX}
                        step={0.01}
                        decimals={2}
                        className="input w-14 py-0.5 px-1 text-xs text-right"
                      />
                    </SettingsRow>
                  </div>
                  <SettingsRow label={t('printBedInput.printerLabel')} htmlFor="printerPreset">
                    <PrinterPresetSelect
                      id="printerPreset"
                      width={printBedSize}
                      depth={printBedDepth}
                      onChange={setPrintBedSize}
                      surface="sidebar"
                    />
                  </SettingsRow>
                  <div data-help-target="print-bed-size">
                    <SettingsRow
                      label={t('sidebar.printBed')}
                      htmlFor="printBedSize"
                      info={t('sidebar.printBedTooltip', {
                        maxWidth: maxGridUnits.width,
                        maxDepth: maxGridUnits.depth,
                      })}
                      unit="mm"
                    >
                      <PrintBedInput
                        id="printBedSize"
                        width={printBedSize}
                        depth={printBedDepth}
                        onChange={setPrintBedSize}
                        variant="compact"
                      />
                    </SettingsRow>
                  </div>
                  {!atGridfinityStandard && (
                    <Button
                      variant="secondary"
                      fullWidth
                      type="button"
                      onClick={() => {
                        resetGridfinityStandard();
                        // The button leaves with the reset, which would drop focus to the page.
                        gridUnitFieldRef.current?.querySelector('input')?.focus();
                      }}
                      className="text-xs py-1.5 px-2 mt-1 text-content-tertiary hover:text-content"
                    >
                      {t('settings.resetGridfinityStandard')}
                    </Button>
                  )}
                </PanelSection>
              </StickyGroupHeader>
            </div>

            <div data-active-baseplate-panel>
              <ActiveBaseplatePanel />
            </div>

            <div className="border-y border-stroke-subtle p-(--space-panel)">
              <Button
                variant="ghost"
                fullWidth
                onClick={() => {
                  setShowInspirationGallery(true);
                  if (shouldPulseGallery) dismissGalleryPulse();
                }}
                className={`justify-start gap-3 text-left p-3 rounded-lg bg-gradient-to-r from-accent/10 to-info/10 hover:from-accent/20 hover:to-info/20 border border-accent/20 group ${shouldPulseGallery ? 'animate-gallery-pulse' : ''}`}
              >
                <div className="w-10 h-10 rounded-lg bg-accent/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <svg
                    className="w-5 h-5 text-accent"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    {ICON_PATHS.dashboard.map((d) => (
                      <path
                        key={d}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d={d}
                      />
                    ))}
                  </svg>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-content">
                    {t('sidebar.inspirationGallery')}
                  </div>
                  <div className="text-xs text-content-tertiary">
                    {t('sidebar.inspirationHint')}
                  </div>
                </div>
                <svg
                  className="w-4 h-4 text-content-tertiary group-hover:translate-x-0.5 transition-transform"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  {ICON_PATHS.chevronRight.map((d) => (
                    <path
                      key={d}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d={d}
                    />
                  ))}
                </svg>
              </Button>
            </div>

            {/* Learn links are real <a href> so Google passes link equity from the SPA to
                /what-is-gridfinity et al. A collapsed group keeps them in the DOM (still crawlable). */}
            <div>
              <StickyGroupHeader variant="band" title={t('sidebar.learn')} defaultExpanded={false}>
                <PanelSection>
                  <p className="text-xs text-content-tertiary leading-relaxed mb-3">
                    {t('sidebar.about')}
                  </p>
                  <AboutGridfinity className="mb-3" />
                  <ul className="text-xs leading-relaxed space-y-1">
                    <li>
                      <a
                        href={DOCS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-content-tertiary hover:text-content hover:underline"
                      >
                        {t('help.readDocs')}
                      </a>
                    </li>
                    {LEARN_LINKS.map((link) => (
                      <li key={link.slug}>
                        <a
                          href={learnHref(link.slug, link.localized, locale)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-content-tertiary hover:text-content hover:underline"
                        >
                          {t(link.labelKey)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </PanelSection>
              </StickyGroupHeader>
            </div>

            {/* Anchor attribution to the bottom so it never floats mid-panel on tall viewports */}
            <div className="mt-auto">
              <AttributionFooter />
            </div>
          </div>
          <UserDock
            onOpenSettings={() =>
              window.dispatchEvent(
                new CustomEvent('open-settings-modal', { detail: { tab: 'account' } })
              )
            }
          />
        </div>
      )}

      {showInspirationGallery && (
        <Suspense fallback={<LoadingFallback variant="overlay" label={t('loading.gallery')} />}>
          <InspirationGallery
            isOpen={showInspirationGallery}
            onClose={() => setShowInspirationGallery(false)}
          />
        </Suspense>
      )}
    </aside>
  );
}
