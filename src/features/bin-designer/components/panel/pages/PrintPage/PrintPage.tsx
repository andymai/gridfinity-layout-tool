import { useTranslation } from '@/i18n';
import { Button } from '@/design-system';
import { useDesignerStore } from '@/features/bin-designer/store';
import { useDesignPreviewActive } from '@/features/bin-designer/store/designPreview';
import { PanelSection } from '@/shared/components/PanelSection';
import { SplitOptionsSection } from '../../SplitOptionsSection';
import { useSplitOptionsSection } from '../../SplitOptionsSection/useSplitOptionsSection';
import { PhysicalUnitsSection } from '../../PhysicalUnitsSection';
import { SetDefaultFooter } from '../../SetDefaultFooter';
import { SlantTooLargeNotice } from '../../shared';

/**
 * Print & output: bed fit (always rendered — a passive all-clear when the bin
 * fits, the split controls when it doesn't, and the design's split switch
 * either way), physical units, the export hand-off, defaults.
 */
export function PrintPage() {
  const t = useTranslation();
  const { needsSplit, keptWhole, slantTooLarge, fitsDiagonally, printBedSize } =
    useSplitOptionsSection();
  const setExportDialogOpen = useDesignerStore((s) => s.setExportDialogOpen);
  const canExport = useDesignerStore(
    (s) =>
      s.generation.mesh !== null &&
      s.generation.mesh.error === null &&
      s.generation.mesh.vertices !== null &&
      s.generation.mesh.normals !== null
  );
  const previewActive = useDesignPreviewActive();
  return (
    <div className="divide-y divide-stroke-subtle/50">
      <PanelSection helpTarget="bd-print-fit" className="space-y-3">
        {slantTooLarge ? (
          <SlantTooLargeNotice width={printBedSize.width} depth={printBedSize.depth} />
        ) : (
          <>
            {!needsSplit && !keptWhole && (
              <p className="text-label text-content-tertiary">
                {t(
                  fitsDiagonally
                    ? 'binDesigner.printFit.fitsDiagonally'
                    : 'binDesigner.printFit.fits',
                  {
                    width: printBedSize.width,
                    depth: printBedSize.depth,
                  }
                )}
              </p>
            )}
            <SplitOptionsSection />
          </>
        )}
      </PanelSection>
      <PanelSection helpTarget="bd-physical-units">
        <PhysicalUnitsSection />
      </PanelSection>
      {/* The page is where print decisions end, so it carries the hand-off to
          the export dialog the header also offers. */}
      <PanelSection>
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          disabled={!canExport || previewActive}
          aria-describedby={previewActive ? 'print-page-preview-blocked' : undefined}
          onClick={() => setExportDialogOpen(true)}
        >
          {t('common.export')}
        </Button>
        {previewActive && (
          <p id="print-page-preview-blocked" className="mt-1 text-label text-content-tertiary">
            {t('binDesigner.preview.applyOrDiscardFirst')}
          </p>
        )}
      </PanelSection>
      <SetDefaultFooter />
    </div>
  );
}
