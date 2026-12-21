import type { ReactNode } from 'react';
import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ExportFileFormat } from '@/shared/types/bin';
import type { BatchOutput } from '@/features/bin-designer/batchExport/batchEstimate';

export type BatchFormat = ExportFileFormat | 'json';

const FORMATS: { value: BatchFormat; label: string }[] = [
  { value: '3mf', label: '3MF' },
  { value: 'stl', label: 'STL' },
  { value: 'step', label: 'STEP' },
  { value: 'json', label: 'JSON' },
];

function OptionRow({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid min-h-8 grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-3">
      <span className="text-xs font-medium text-content-secondary">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

interface BatchExportOptionsProps {
  readonly format: BatchFormat;
  readonly output: BatchOutput;
  /** Some of the models have colors, which only 3MF can hold. */
  readonly colored: boolean;
  readonly disabled: boolean;
  readonly onFormatChange: (format: BatchFormat) => void;
  readonly onOutputChange: (output: BatchOutput) => void;
}

/** What each model becomes: the file format, and for 3MF one file each or one project. */
export function BatchExportOptions({
  format,
  output,
  colored,
  disabled,
  onFormatChange,
  onOutputChange,
}: BatchExportOptionsProps) {
  const t = useTranslation();
  let hint: string | null = null;
  if (format === 'json') hint = t('binDesigner.batchExport.jsonHint');
  else if (format !== '3mf' && colored) hint = t('binDesigner.batchExport.colorsHint');
  else if (format === '3mf' && output === 'project')
    hint = t('binDesigner.batchExport.projectHint');

  return (
    <div className="flex flex-col gap-1.5">
      <OptionRow label={t('export.format')}>
        <SegmentedControl
          aria-label={t('export.format')}
          options={FORMATS.map((option) => ({ ...option, disabled }))}
          value={format}
          onChange={onFormatChange}
        />
      </OptionRow>
      {format === '3mf' && (
        <OptionRow label={t('binDesigner.batchExport.output')}>
          <SegmentedControl
            aria-label={t('binDesigner.batchExport.output')}
            options={[
              { value: 'files', label: t('binDesigner.batchExport.outputFiles'), disabled },
              { value: 'project', label: t('binDesigner.batchExport.outputProject'), disabled },
            ]}
            value={output}
            onChange={onOutputChange}
          />
        </OptionRow>
      )}
      {hint !== null && <p className="text-xs text-content-tertiary">{hint}</p>}
    </div>
  );
}
