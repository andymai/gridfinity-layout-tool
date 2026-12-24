import type { RefObject } from 'react';
import { useLayoutStore } from '@/core/store/layout';
import { useTranslation } from '@/i18n';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { PartBarHandle } from '@/shared/components/preview/parts/PartBar';
import { PartBar } from '@/shared/components/preview/parts/PartBar';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { PlatePart } from '../../utils/plateParts';
import { isSynced, removePadding, showPlateSettings } from './plateActions';
import { platePartName } from './platePartName';

interface PlatePartBarProps {
  readonly handle: RefObject<PartBarHandle | null>;
  readonly part: PlatePart;
  /** Something else has its room for now. The part stays selected. */
  readonly away: boolean;
  readonly viewCube: boolean;
}

/** The name and size of the selected part of the plate, and what can be done with it. */
export function PlatePartBar({ handle, part, away, viewCube }: PlatePartBarProps) {
  const t = useTranslation();
  const { readout, mmTitle } = useMeasureUnit();
  const ask = useAskAiEntry((s) => s.ask);
  const synced = useLayoutStore(isSynced);
  const select = useBaseplatePageStore((s) => s.setSelectedPart);
  const label = platePartName(part, t);

  const remove = (): void => {
    if (part.kind !== 'padding') return;
    removePadding(part, t('binDesigner.part.removed', { name: label }), t('common.undo'));
    select(null);
  };

  return (
    <PartBar
      {...{ handle, label, away, viewCube }}
      onEdit={() => showPlateSettings(part, { focus: true })}
      onAsk={ask ? () => ask({ way: 'part', about: label }) : undefined}
      onRemove={part.kind === 'padding' ? remove : undefined}
    >
      <span
        className="whitespace-nowrap pr-2 text-label text-content-secondary"
        title={mmTitle(...part.sizeMm)}
      >
        {readout(...part.sizeMm)}
      </span>
      {part.kind === 'grid' && synced && (
        <span className="truncate pr-2 text-label text-content-tertiary">
          {t('baseplate.part.synced')}
        </span>
      )}
    </PartBar>
  );
}
