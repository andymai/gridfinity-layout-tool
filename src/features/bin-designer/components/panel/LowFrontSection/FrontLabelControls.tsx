import { useId } from 'react';
import {
  LOW_FRONT_LABEL_PLATES,
  type LowFrontLabelPlates,
} from '@/features/bin-designer/types/lowFront';
import { FeatureToggle } from '../FeatureToggle';
import { CompartmentTextInput } from '../LabelTabsSection/CompartmentTextInput';
import { LabelPlatesControls } from '../LabelTabsSection/LabelPlatesControls';
import { Hint, ShapePicker } from '../shared';
import { useFrontLabel } from './useFrontLabel';

const PLATE_LABELS: Record<LowFrontLabelPlates, string> = {
  wide: 'binDesigner.lowFront.label.wide',
  cells: 'binDesigner.lowFront.label.cells',
};

export function FrontLabelControls() {
  const { state, meta, handlers, t } = useFrontLabel();
  const messageId = useId();

  return (
    <FeatureToggle
      label={t('binDesigner.lowFront.label.title')}
      checked={state.enabled}
      onChange={handlers.toggle}
      disabledReason={meta.locked}
      info={t('binDesigner.lowFront.label.aboutDetail', { min: meta.minHeightMm })}
      primaryControls={
        <div className="space-y-3">
          <ShapePicker
            options={LOW_FRONT_LABEL_PLATES.map((value) => ({
              value,
              label: t(PLATE_LABELS[value]),
            }))}
            value={state.plates}
            onChange={handlers.setPlates}
            ariaLabel={t('binDesigner.lowFront.label.plates')}
          />
          {state.problem !== undefined && <Hint>{state.problem}</Hint>}
          {state.fields.length > 0 && (
            <div className="space-y-1.5">
              {state.fields.map(({ compartmentId, displayNumber, value, overflows }) => {
                const describedBy = overflows ? `${messageId}-${displayNumber}` : undefined;
                return (
                  <div key={compartmentId ?? 'wide'} className="flex flex-col">
                    <CompartmentTextInput
                      multiline={compartmentId !== null}
                      minRows={1}
                      committedValue={value}
                      compartmentId={compartmentId ?? 0}
                      placeholder={t('binDesigner.tabEngravedTextPlaceholder')}
                      ariaLabel={
                        compartmentId === null
                          ? t('binDesigner.lowFront.label.title')
                          : t('binDesigner.tabEngravedTextAriaLabel', { n: displayNumber })
                      }
                      onCommit={
                        compartmentId === null
                          ? (_, text) => handlers.commitWideText(text)
                          : handlers.commitCompartmentText
                      }
                      invalid={overflows}
                      describedBy={describedBy}
                    />
                    {overflows && (
                      <p id={describedBy} role="status" className="mt-1 text-label text-warning">
                        {t('binDesigner.labelTextTooLong')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {state.showPlateList && <LabelPlatesControls />}
        </div>
      }
    />
  );
}
