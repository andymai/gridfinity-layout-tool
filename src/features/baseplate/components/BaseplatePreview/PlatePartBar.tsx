import type { RefObject } from 'react';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useLayoutStore } from '@/core/store/layout';
import { useTranslation } from '@/i18n';
import { trackViewToolUsed } from '@/shared/analytics/posthog/editorEvents';
import { useAskAiEntry } from '@/shared/askAi/askAiEntry';
import type { PartBarHandle } from '@/shared/components/preview/parts/PartBar';
import { PartBar } from '@/shared/components/preview/parts/PartBar';
import type { PartNumber } from '@/shared/components/preview/parts/PartNumbers';
import { PartNumbers } from '@/shared/components/preview/parts/PartNumbers';
import { useMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import type { PlatePart } from '@/features/baseplate/utils/plateParts';
import { PADDING } from '@/features/baseplate/utils/plateParts';
import {
  PADDING_BUTTON_STEP,
  PADDING_MAX,
  PADDING_MIN,
  roundMm,
} from '@/features/baseplate/components/PaddingStepper/constants';
import {
  isSynced,
  removePadding,
  setPadding,
  showPlateSettings,
} from '@/features/baseplate/components/BaseplatePreview/plateActions';
import { platePartName } from './platePartName';

interface PlatePartBarProps {
  readonly handle: RefObject<PartBarHandle | null>;
  readonly part: PlatePart;
  /** Something else has its room for now. The part stays selected. */
  readonly away: boolean;
  readonly viewCube: boolean;
}

export function PlatePartBar({ handle, part, away, viewCube }: PlatePartBarProps) {
  const t = useTranslation();
  const { unit, readout, mmTitle } = useMeasureUnit();
  const ask = useAskAiEntry((s) => s.ask);
  const synced = useLayoutStore(isSynced);
  const select = useBaseplatePageStore((s) => s.setSelectedPart);
  const plate = useLayoutStore((s) => s.layout.baseplateParams ?? DEFAULT_BASEPLATE_PARAMS);
  const label = platePartName(part, t);

  const remove = (): void => {
    if (part.kind !== 'padding') return;
    removePadding(part, t('binDesigner.part.removed', { name: label }), t('common.undo'));
    select(null);
  };

  const numbers: readonly PartNumber[] =
    part.kind === 'padding'
      ? [
          {
            label: t('common.labelWithUnit', {
              label: t('baseplate.padding'),
              unit: t('units.symbol.mm'),
            }),
            mm: plate[PADDING[part.side]],
            minMm: PADDING_MIN,
            maxMm: PADDING_MAX,
            stepMm: PADDING_BUTTON_STEP,
            set: (typed) => {
              const next = roundMm(typed);
              // Without any, the part is gone.
              if (next <= 0) remove();
              else if (next !== plate[PADDING[part.side]]) setPadding(part, next);
              return null;
            },
          },
        ]
      : [];

  return (
    <PartBar
      {...{ handle, label, away, viewCube }}
      onEdit={() => showPlateSettings(part, { focus: true })}
      onAsk={
        ask
          ? (text) => {
              trackViewToolUsed('baseplate', 'part_ask');
              ask({ way: 'part', text, send: true, part: { session: 0, key: part.key } });
            }
          : undefined
      }
      onRemove={part.kind === 'padding' ? remove : undefined}
      numbers={numbers.length > 0 && <PartNumbers key={part.key} numbers={numbers} />}
    >
      {/* The field is in mm, whatever unit the sizes are read in. */}
      {(numbers.length === 0 || unit !== 'mm') && (
        <span
          className="whitespace-nowrap pr-2 text-label text-content-secondary"
          title={mmTitle(...part.sizeMm)}
        >
          {readout(...part.sizeMm)}
        </span>
      )}
      {part.kind === 'grid' && synced && (
        <span className="truncate pr-2 text-label text-content-tertiary">
          {t('baseplate.part.synced')}
        </span>
      )}
    </PartBar>
  );
}
