import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ExportFileFormat } from '@/shared/types/bin';

export interface ExportFilesChoiceProps {
  readonly format: ExportFileFormat;
  readonly oneProject: boolean;
  readonly onChange: (oneProject: boolean) => void;
}

export function ExportFilesChoice({ format, oneProject, onChange }: ExportFilesChoiceProps) {
  const t = useTranslation();
  const canBeProject = format === '3mf';
  const isProject = canBeProject && oneProject;
  const hints = isProject
    ? [t('binDesigner.batchExport.projectHint'), t('baseplate.export.projectNoGuide')]
    : [
        t('baseplate.export.zipHint'),
        ...(canBeProject ? [] : [t('baseplate.export.projectNeeds3mf')]),
      ];

  return (
    <div className="mb-4">
      <span className="mb-2 block text-sm font-medium text-content-secondary">
        {t('binDesigner.batchExport.output')}
      </span>
      <SegmentedControl
        aria-label={t('binDesigner.batchExport.output')}
        options={[
          { value: 'pieces', label: t('baseplate.export.outputFiles') },
          {
            value: 'project',
            label: t('binDesigner.batchExport.outputProject'),
            disabled: !canBeProject,
          },
        ]}
        value={isProject ? 'project' : 'pieces'}
        onChange={(value) => onChange(value === 'project')}
      />
      <p className="mt-2 text-xs text-content-tertiary">{hints.join(' ')}</p>
    </div>
  );
}
