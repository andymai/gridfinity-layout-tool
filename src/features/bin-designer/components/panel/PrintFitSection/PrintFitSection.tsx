import { useCallback } from 'react';
import { Button } from '@/design-system';
import { useTranslation } from '@/i18n';
import { useLayoutStore } from '@/core/store/layout';
import { SettingsRow } from '@/shared/components/SettingsRow';
import { PrintBedInput } from '@/shared/components/PrintBedInput';
import { SplitOptionsSection } from '../SplitOptionsSection';
import { useSplitOptionsSection } from '../SplitOptionsSection/useSplitOptionsSection';
import { SlantTooLargeNotice, SubHeader } from '../shared';
import { NOZZLE_TARGET, PRINT_BED_TARGET } from '../../../search/controlAvailability';

function openPrintSettings(): void {
  window.dispatchEvent(new CustomEvent('open-settings-modal', { detail: { tab: 'print' } }));
}

export function PrintFitSection() {
  const t = useTranslation();
  const {
    needsSplit,
    keptWhole,
    bedFitShown,
    slantTooLarge,
    fitsDiagonally,
    printBedSize,
    nozzleSizeMm,
  } = useSplitOptionsSection();
  const fits = !needsSplit && !keptWhole && !slantTooLarge && !fitsDiagonally;

  const handlePrintBedChange = useCallback((width: number, depth?: number) => {
    useLayoutStore.getState().setPrintBedSize(width, depth);
  }, []);

  return (
    <div className="space-y-3">
      <SubHeader>{t('binDesigner.printFit.heading')}</SubHeader>
      {fits && (
        <p className="text-label text-content-tertiary">
          {t('binDesigner.printFit.fits', {
            width: printBedSize.width,
            depth: printBedSize.depth,
          })}
        </p>
      )}
      <div className="space-y-2">
        <div data-help-target={PRINT_BED_TARGET}>
          <SettingsRow
            label={t('settings.printBed')}
            info={t('binDesigner.printBedTooltip')}
            unit="mm"
          >
            <PrintBedInput
              width={printBedSize.width}
              depth={printBedSize.depth}
              onChange={handlePrintBedChange}
              variant="compact"
            />
          </SettingsRow>
        </div>
        <div data-help-target={NOZZLE_TARGET}>
          <SettingsRow label={t('settings.nozzleSize')} info={t('binDesigner.nozzleSizeTooltip')}>
            <span className="whitespace-nowrap text-xs tabular-nums text-content-secondary">
              {nozzleSizeMm} mm
            </span>
            <Button
              variant="ghost"
              type="button"
              onClick={openPrintSettings}
              className="h-auto whitespace-nowrap rounded-none bg-transparent px-0 py-0 text-xs font-normal text-info underline underline-offset-2 hover:bg-transparent hover:text-info/80"
            >
              {t('binDesigner.printFit.changeNozzle')}
            </Button>
          </SettingsRow>
        </div>
      </div>
      {slantTooLarge ? (
        <SlantTooLargeNotice width={printBedSize.width} depth={printBedSize.depth} />
      ) : (
        <>
          {fitsDiagonally && (
            <p className="text-label text-content-tertiary">
              {t('binDesigner.printFit.fitsDiagonally', {
                width: printBedSize.width,
                depth: printBedSize.depth,
              })}
            </p>
          )}
          {bedFitShown && <SplitOptionsSection />}
        </>
      )}
    </div>
  );
}
