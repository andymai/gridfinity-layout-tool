import type { ReactNode } from 'react';
import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { Translations } from '@/i18n';
import type { ExportFileFormat } from '@/shared/types/bin';
import type { BatchOutput } from '@/features/bin-designer/batchExport/batchEstimate';

export type BatchFormat = ExportFileFormat | 'json';

const FORMATS: { value: BatchFormat; label: string }[] = [
  { value: '3mf', label: '3MF' },
  { value: 'stl', label: 'STL' },
  { value: 'step', label: 'STEP' },
  { value: 'json', label: 'JSON' },
];

const HINTS: Readonly<Record<BatchFormat, keyof Translations>> = {
  '3mf': 'binDesigner.batchExport.threeMfHint',
  stl: 'binDesigner.batchExport.stlHint',
  step: 'binDesigner.batchExport.stepHint',
  json: 'binDesigner.batchExport.jsonHint',
};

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
  /** What gets a file of its own. Absent: each design. */
  readonly filesLabel?: string;
  /** Leaves out the design files, which only a saved design has. */
  readonly printOnly?: boolean;
  readonly onFormatChange: (format: BatchFormat) => void;
  readonly onOutputChange: (output: BatchOutput) => void;
}

export function BatchExportOptions({
  format,
  output,
  colored,
  disabled,
  filesLabel,
  printOnly = false,
  onFormatChange,
  onOutputChange,
}: BatchExportOptionsProps) {
  const t = useTranslation();
  const project = format === '3mf' && output === 'project';
  let hint: keyof Translations = HINTS[format];
  if (project) hint = 'binDesigner.batchExport.projectHint';
  else if (colored && (format === 'stl' || format === 'step')) {
    hint = 'binDesigner.batchExport.colorsHint';
  }

  return (
    <div className="flex flex-col gap-1.5">
      <OptionRow label={t('export.format')}>
        <SegmentedControl
          aria-label={t('export.format')}
          options={FORMATS.filter(({ value }) => !printOnly || value !== 'json').map((option) => ({
            ...option,
            disabled,
          }))}
          value={format}
          onChange={onFormatChange}
        />
      </OptionRow>
      <OptionRow label={t('binDesigner.batchExport.output')}>
        <SegmentedControl
          aria-label={t('binDesigner.batchExport.output')}
          options={[
            {
              value: 'files',
              label: filesLabel ?? t('binDesigner.batchExport.outputFiles'),
              disabled,
            },
            {
              value: 'project',
              label: t('binDesigner.batchExport.outputProject'),
              disabled: disabled || format !== '3mf',
            },
          ]}
          value={project ? 'project' : 'files'}
          onChange={onOutputChange}
        />
      </OptionRow>
      <p className="text-xs text-content-tertiary sm:pl-[6.25rem]">{t(hint)}</p>
    </div>
  );
}
