import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { CONSTRAINTS } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { useTranslation } from '@/i18n';
import { PrinterPresetSelect, useHasPickedPrinter } from '@/shared/components/PrinterPresetSelect';
import { useMutations } from '@/shared/contexts';

export interface ExportPrinterQuestionProps {
  splitsAutomatically: boolean;
}

export function ExportPrinterQuestion({ splitsAutomatically }: ExportPrinterQuestionProps) {
  const t = useTranslation();
  const mutations = useMutations();
  const hasPickedPrinter = useHasPickedPrinter();
  const [answeredHere, setAnsweredHere] = useState(false);
  const { width, depth } = useLayoutStore(
    useShallow((s) => ({
      width: s.layout.printBedSize,
      depth: s.layout.printBedDepth ?? s.layout.printBedSize,
    }))
  );

  const hasDefaultBed =
    width === CONSTRAINTS.PRINT_BED_MM_DEFAULT && depth === CONSTRAINTS.PRINT_BED_MM_DEFAULT;
  const asks = splitsAutomatically && hasDefaultBed && !hasPickedPrinter;
  if (!asks && !answeredHere) return null;

  return (
    <div className="mb-4">
      <label
        htmlFor="bp-exportPrinter"
        className="mb-2 block text-sm font-medium text-content-secondary"
      >
        {t('baseplate.export.printerQuestion')}
      </label>
      <PrinterPresetSelect
        id="bp-exportPrinter"
        variant="mobile"
        width={width}
        depth={depth}
        onChange={(newWidth, newDepth) => {
          setAnsweredHere(true);
          mutations.setPrintBedSize(newWidth, newDepth);
        }}
        surface="export"
      />
    </div>
  );
}
