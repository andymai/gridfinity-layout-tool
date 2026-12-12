/**
 * A caption on the lid's top face. The worker places it on the clear area of
 * the plate.
 */

import type { TextMode } from '@/features/bin-designer/types';
import { FeatureTip } from '../../FeatureTip';
import { FeatureToggle } from '../FeatureToggle';
import { CompartmentTextInput } from '../LabelTabsSection/CompartmentTextInput';
import { AnchorPicker } from '../../controls/AnchorPicker';
import {
  CaptionStyleRow,
  DependencyHint,
  Hint,
  TextFinishGrid,
  TextRotationControl,
} from '../shared';
import { useLidTextSection } from './useLidTextSection';

const TEXT_MODE_OPTIONS: readonly TextMode[] = ['engrave', 'emboss', 'through-cut'] as const;

export function LidTextSection() {
  const { state, handlers, t } = useLidTextSection();

  return (
    <div className="space-y-2">
      <FeatureToggle
        label={t('binDesigner.lid.section.text')}
        checked={state.isOpen}
        onChange={handlers.toggleLidText}
        disabledReason={state.disabledReason}
        badge={<FeatureTip tip="lidText" feature={t('binDesigner.lid.section.text')} />}
        primaryControls={
          <>
            <CompartmentTextInput
              multiline
              committedValue={state.lidText}
              compartmentId={0}
              placeholder={t('binDesigner.lid.text.placeholder')}
              ariaLabel={t('binDesigner.lid.text.aria')}
              onCommit={handlers.commitLidText}
            />
            {state.hasLidText && (
              <>
                <CaptionStyleRow
                  layer={state.lidStyle}
                  finish={state.textMode}
                  anchor={state.anchor}
                  onReset={handlers.resetStyle}
                >
                  <TextFinishGrid
                    modes={TEXT_MODE_OPTIONS}
                    value={state.textMode}
                    onChange={handlers.setTextMode}
                  />
                  {state.textMode === 'through-cut' && (
                    <Hint>{t('binDesigner.textMode.throughCutStencilNote')}</Hint>
                  )}
                  <AnchorPicker
                    value={state.anchor}
                    onChange={handlers.setAnchor}
                    caption={t('binDesigner.type.anchor')}
                    label={t('binDesigner.lid.text.anchor')}
                  />
                  <TextRotationControl value={state.rotation} onChange={handlers.setRotation} />
                </CaptionStyleRow>
                {state.onTrayFloor && <Hint>{t('binDesigner.lid.text.trayHint')}</Hint>}
                {state.onStackLipFloor && <Hint>{t('binDesigner.lid.text.stackLipHint')}</Hint>}
                {state.embossBlocksStacking && (
                  <Hint info={t('binDesigner.lid.text.stackLipEmbossWarningDetail')}>
                    {t('binDesigner.lid.text.stackLipEmbossWarning')}
                  </Hint>
                )}
              </>
            )}
          </>
        }
      />
      {state.disabledByStackGrid && (
        <DependencyHint
          actionLabel={t('binDesigner.lid.text.useStackLipOnly')}
          onAction={handlers.toggleStackLipOnly}
        />
      )}
    </div>
  );
}
