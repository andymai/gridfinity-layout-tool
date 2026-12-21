import { useState } from 'react';
import type { ComponentProps } from 'react';
import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ExportDialog } from '@/shared/components/ExportDialog';
import { useBatchExport } from '@/features/bin-designer/batchExport/useBatchExport';
import { SizeSetExport } from './SizeSetExport';
import { startRanges } from './sizeChoice';
import type { SizeChoice } from './sizeChoice';

type Scope = NonNullable<ComponentProps<typeof ExportDialog>['scope']>;

interface SizeSetScopeOptions extends Omit<
  ComponentProps<typeof SizeSetExport>,
  'choice' | 'run' | 'onChoiceChange'
> {
  readonly designId: string | null;
  /** An export of the one size runs. */
  readonly locked: boolean;
  readonly several: boolean;
  readonly onSeveralChange: (several: boolean) => void;
}

/** The switch from the open design's own size to several sizes, and what it shows. */
export function useSizeSetScope({
  designId,
  locked,
  several,
  onSeveralChange,
  ...view
}: SizeSetScopeOptions): Scope {
  const t = useTranslation();
  const run = useBatchExport();
  // It outlives the dialog, so a second export of the design starts from the same sizes.
  const [kept, setKept] = useState<{ designId: string | null; choice: SizeChoice } | null>(null);
  const choice =
    kept !== null && kept.designId === designId
      ? kept.choice
      : { ranges: startRanges(view.params), flipped: new Set<string>() };
  const busy = run.progress !== null;

  return {
    busy,
    control: (
      <SegmentedControl
        fullWidth
        aria-label={t('binDesigner.sizeSet.scope')}
        options={[
          { value: 'one', label: t('binDesigner.sizeSet.one'), disabled: busy || locked },
          { value: 'several', label: t('binDesigner.sizeSet.several'), disabled: busy || locked },
        ]}
        value={several ? 'several' : 'one'}
        onChange={(value) => onSeveralChange(value === 'several')}
      />
    ),
    content: several ? (
      <SizeSetExport
        {...view}
        choice={choice}
        run={run}
        onChoiceChange={(next) => setKept({ designId, choice: next })}
      />
    ) : null,
  };
}
