import type { ReactNode } from 'react';
import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ModelLook } from './modelLook';
import { SwitchRow } from './SwitchRow';

export interface DisplayControl {
  readonly look: ModelLook;
  readonly onLook: (look: ModelLook) => void;
  /** Absent where there is only one compartment. */
  readonly compartmentSizes?: { readonly on: boolean; readonly onToggle: () => void };
  /** The colors of the model and of the backdrop. Absent where they are not the reader's to set. */
  readonly colors?: ReactNode;
}

export function DisplayMenu({
  display: { look, onLook, compartmentSizes, colors },
}: {
  readonly display: DisplayControl;
}) {
  const t = useTranslation();
  return (
    <>
      <SegmentedControl<ModelLook>
        fullWidth
        aria-label={t('previewBar.look')}
        value={look}
        onChange={onLook}
        options={[
          { value: 'solid', label: t('previewBar.solid') },
          { value: 'xray', label: t('binDesigner.xray'), title: t('binDesigner.toggleXray') },
          {
            value: 'lines',
            label: t('previewBar.lines'),
            title: t('binDesigner.toggleWireframe'),
          },
        ]}
      />
      {compartmentSizes && (
        <SwitchRow
          label={t('previewBar.compartmentSizes')}
          checked={compartmentSizes.on}
          onChange={compartmentSizes.onToggle}
        />
      )}
      {colors && <div className="border-t border-stroke-subtle pt-3">{colors}</div>}
    </>
  );
}
