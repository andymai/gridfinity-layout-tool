import type { ReactNode } from 'react';
import { SegmentedControl } from '@/design-system';
import { useTranslation } from '@/i18n';
import type { ModelLook } from './modelLook';
import { SwitchRow } from './SwitchRow';

export interface SupportsControl {
  readonly on: boolean;
  readonly onToggle: () => void;
  readonly color: string;
  /** Null until the exact shape is built. */
  readonly found: boolean | null;
  /** Parts that print apart from the model, which nobody looked at. */
  readonly hasLooseParts: boolean;
}

export interface DisplayControl {
  readonly look: ModelLook;
  readonly onLook: (look: ModelLook) => void;
  /** Absent where there is only one compartment. */
  readonly compartmentSizes?: { readonly on: boolean; readonly onToggle: () => void };
  /** Absent for what prints in pieces or at an angle. */
  readonly supports?: SupportsControl;
  /** The colors of the model and of the backdrop. Absent where they are not the reader's to set. */
  readonly colors?: ReactNode;
}

function SupportsRow({ on, onToggle, color, found, hasLooseParts }: SupportsControl) {
  const t = useTranslation();
  const result = found
    ? t('previewBar.supportsFound')
    : t(found === null ? 'previewBar.supportsWaiting' : 'previewBar.supportsNone');
  return (
    <div>
      <SwitchRow label={t('previewBar.supports')} checked={on} onChange={onToggle} />
      <div role="status" className="space-y-1 text-xs text-content-tertiary">
        {on && (
          <p className="flex items-baseline gap-2">
            {found && (
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-sm"
                style={{ backgroundColor: color }}
              />
            )}
            {result}
          </p>
        )}
        {on && hasLooseParts && <p>{t('previewBar.supportsLooseParts')}</p>}
      </div>
    </div>
  );
}

export function DisplayMenu({
  display: { look, onLook, compartmentSizes, supports, colors },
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
      {supports && <SupportsRow {...supports} />}
      {colors && <div className="border-t border-stroke-subtle pt-3">{colors}</div>}
    </>
  );
}
