/**
 * Text on the interior floor. The worker places it on the largest
 * clear stretch of floor; this section only edits the caption and its style.
 */

import { cn } from '@/design-system/cn';
import type { TextMode } from '@/features/bin-designer/types';
import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { CompartmentTextInput } from '../LabelTabsSection/CompartmentTextInput';
import { AnchorPicker } from '../../controls/AnchorPicker';
import { CaptionStyleRow, Hint, TextFinishGrid, TextRotationControl } from '../shared';
import { useFloorTextSection } from './useFloorTextSection';

/** A floor has a base under it, so it offers no through-cut. */
const TEXT_MODE_OPTIONS: readonly TextMode[] = ['engrave', 'emboss'] as const;

export function FloorTextSection() {
  const { t, state, handlers } = useFloorTextSection();
  const heading = t('binDesigner.floor.text.heading');

  return (
    <FeatureToggle
      label={heading}
      checked={state.isOpen}
      onChange={handlers.toggle}
      disabledReason={state.disabledReason}
      badge={
        <FeatureTip tip="floorText" feature={heading} detail={t('binDesigner.floor.text.hint')} />
      }
      primaryControls={
        <>
          <div>
            <CompartmentTextInput
              multiline
              committedValue={state.text}
              compartmentId={0}
              placeholder={t('binDesigner.walls.text.placeholder')}
              ariaLabel={t('binDesigner.floor.text.fieldAria')}
              onCommit={handlers.commitText}
            />
            <p
              role="status"
              className={cn('text-label leading-relaxed text-warning', state.noRoom && 'mt-1')}
            >
              {state.noRoom && t('binDesigner.floor.text.noRoom')}
            </p>
          </div>
          <FeatureToggle
            label={t('binDesigner.floor.text.fromBin')}
            checked={state.fromBin}
            onChange={handlers.toggleFromBin}
          />
          {state.fromBin && <Hint>{t('binDesigner.floor.text.fromBinHint')}</Hint>}
          {state.hasText && (
            <CaptionStyleRow
              layer={state.floorStyle}
              finish={state.mode}
              anchor={state.anchor}
              onReset={handlers.resetStyle}
            >
              <TextFinishGrid
                modes={TEXT_MODE_OPTIONS}
                value={state.mode}
                onChange={handlers.setMode}
              />
              <AnchorPicker
                value={state.anchor}
                onChange={handlers.setAnchor}
                caption={t('binDesigner.type.anchor')}
                label={t('binDesigner.floor.text.anchor')}
              />
              <TextRotationControl value={state.rotation} onChange={handlers.setRotation} />
            </CaptionStyleRow>
          )}
        </>
      }
    />
  );
}
