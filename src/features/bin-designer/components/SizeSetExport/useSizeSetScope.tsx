import { useState } from 'react';
import type { ComponentProps } from 'react';
import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ExportDialog } from '@/shared/components/ExportDialog';
import { useBatchExport } from '@/features/bin-designer/batchExport/useBatchExport';
import { SizeSetExport } from './SizeSetExport';
import { startRanges } from './sizeChoice';
import type { SizeChoice } from './sizeChoice';
import type { SizeRanges } from '@/features/bin-designer/types/sizeRanges';

type Scope = NonNullable<ComponentProps<typeof ExportDialog>['scope']>;

interface SizeSetScopeOptions extends Omit<
  ComponentProps<typeof SizeSetExport>,
  'choice' | 'run' | 'onChoiceChange'
> {
  readonly session: number;
  readonly asked: SizeRanges | null;
  readonly locked: boolean;
  readonly several: boolean;
  readonly onSeveralChange: (several: boolean) => void;
}

export function useSizeSetScope({
  session,
  asked,
  locked,
  several,
  onSeveralChange,
  ...view
}: SizeSetScopeOptions): Scope {
  const t = useTranslation();
  const run = useBatchExport();
  // It outlives the dialog, so a second export of the design starts from the same sizes. It keys
  // on the session, not the id: no unsaved design has an id, and a first save gives it one.
  const [kept, setKept] = useState<{ session: number; choice: SizeChoice } | null>(null);
  // Set during render, as React adjusts state to a new prop: an effect would show one frame of the old sizes.
  const [seen, setSeen] = useState<SizeRanges | null>(null);
  if (asked !== seen) {
    setSeen(asked);
    if (asked !== null) {
      setKept({ session, choice: { ranges: asked, flipped: new Set<string>() } });
      onSeveralChange(true);
    }
  }
  const choice =
    kept !== null && kept.session === session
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
        onChoiceChange={(next) => setKept({ session, choice: next })}
      />
    ) : null,
  };
}
