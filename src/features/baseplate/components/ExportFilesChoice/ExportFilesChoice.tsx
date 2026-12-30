import { SegmentedControl } from '@/design-system';
import { useLocale, useTranslation } from '@/i18n';
import type { ExportFileFormat } from '@/shared/types/bin';
import type { PlateContents } from '@/features/baseplate/utils/plateContents';

export interface ExportFilesChoiceProps {
  readonly format: ExportFileFormat;
  readonly oneProject: boolean;
  readonly contents: PlateContents;
  readonly onChange: (oneProject: boolean) => void;
}

export function ExportFilesChoice({
  format,
  oneProject,
  contents,
  onChange,
}: ExportFilesChoiceProps) {
  const t = useTranslation();
  const { locale } = useLocale();
  const canBeProject = format === '3mf';
  const isProject = canBeProject && oneProject;
  const { pieces, stacks, keys, clips, strips } = contents;

  const oneFileHint = (): string => {
    const parts = [
      pieces > 0 && t('baseplate.splitInfo', { count: pieces }),
      stacks > 0 && t('baseplate.export.stacks', { count: stacks }),
      keys > 0 && t('baseplate.export.keys', { count: keys }),
      clips > 0 && t('baseplate.export.clips', { count: clips }),
      strips > 0 && t('baseplate.export.strips', { count: strips }),
    ].filter((part) => part !== false);
    return t('baseplate.export.oneFileHint', {
      parts: new Intl.ListFormat(locale, { type: 'conjunction' }).format(parts),
    });
  };
  const zipHint = (): string =>
    canBeProject
      ? t('baseplate.export.zipHint')
      : `${t('baseplate.export.zipHint')} ${t('baseplate.export.projectNeeds3mf')}`;

  return (
    <div className="mb-4">
      <span className="mb-2 block text-sm font-medium text-content-secondary">
        {t('binDesigner.batchExport.output')}
      </span>
      <SegmentedControl
        aria-label={t('binDesigner.batchExport.output')}
        className="max-md:[&_button]:min-h-10"
        options={[
          { value: 'pieces', label: t('baseplate.export.outputFiles') },
          {
            value: 'project',
            label: t('baseplate.export.outputOne'),
            disabled: !canBeProject,
          },
        ]}
        value={isProject ? 'project' : 'pieces'}
        onChange={(value) => onChange(value === 'project')}
      />
      <p className="mt-2 text-xs text-content-tertiary">{isProject ? oneFileHint() : zipHint()}</p>
    </div>
  );
}
