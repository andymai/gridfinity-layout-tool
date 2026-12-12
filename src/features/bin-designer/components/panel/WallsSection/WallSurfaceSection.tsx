/**
 * Wall surface styling: carved patterns on the outer walls. Lives in Appearance;
 * thickness stays with Shape and wall text with Text.
 */

import { SliderInput } from '@/design-system';
import {
  PATTERN_WEB_THICKNESS_MAX,
  PATTERN_WEB_THICKNESS_MIN,
  PATTERN_WEB_THICKNESS_STEP,
  WALL_PATTERN_SIDES,
  isKumikoPattern,
} from '@/features/bin-designer/types';
import { jumpToDesignerControl } from '@/features/bin-designer/settingsManifest';
import { useWallsSection } from './useWallsSection';
import { PatternSelector } from './PatternSelector';
import { FeatureToggle } from '../FeatureToggle';
import { FeatureTip } from '../../FeatureTip';
import {
  DependencyHint,
  FieldLabel,
  Hint,
  LabelInfo,
  SideSelector,
  SubHeader,
  type SideState,
} from '../shared';

export function WallSurfaceSection() {
  const { state, handlers, t } = useWallsSection();

  // A slot-blocked wall can't carry a pattern, and SideSelector renders a
  // disabled side as off — so the stored selection passes through unchanged and
  // is restored the moment the slots go away.
  const patternSideStates: SideState[] = WALL_PATTERN_SIDES.map((side) => ({
    side,
    label: t(`binDesigner.lid.side.${side}`),
    active: state.patternSides[side],
    disabled: state.patternSideBlocked[side],
    title: state.patternSideBlocked[side]
      ? t('binDesigner.walls.pattern.sides.slotted')
      : undefined,
  }));

  return (
    <div className="space-y-4">
      <SubHeader>{t('binDesigner.style.section.wallSurface')}</SubHeader>
      <div>
        <PatternSelector
          selectedPattern={state.patternEnabled ? state.pattern : null}
          onChange={handlers.handlePatternChange}
          disabled={state.patternDisabled}
          disabledReason={state.patternDisabledReason}
          labelAddon={
            <FeatureTip tip="wallPattern" feature={t('binDesigner.walls.pattern.label')} />
          }
        />
        {state.patternPartialNote && state.patternEnabled && (
          <p className="text-label text-content-tertiary mt-1">{state.patternPartialNote}</p>
        )}
        {state.patternEnabled && !state.patternDisabled && (
          <>
            <div className="mt-3">
              <SliderInput
                label={t('binDesigner.walls.pattern.scale')}
                value={state.patternScalePercent}
                onChange={handlers.handleScaleChange}
                min={0}
                max={100}
                step={5}
                unit="%"
                info={t('binDesigner.walls.pattern.scaleHint')}
              />
            </div>
            {!isKumikoPattern(state.pattern) && (
              <div className="mt-3">
                <SliderInput
                  label={t('binDesigner.walls.pattern.strutWidth')}
                  value={state.patternWebThickness}
                  onChange={handlers.handleWebThicknessChange}
                  min={PATTERN_WEB_THICKNESS_MIN}
                  max={PATTERN_WEB_THICKNESS_MAX}
                  step={PATTERN_WEB_THICKNESS_STEP}
                  unit="mm"
                  labelAddon={
                    <LabelInfo label={t('binDesigner.walls.pattern.strutWidth')}>
                      {t('binDesigner.walls.pattern.strutWidthHint')}
                    </LabelInfo>
                  }
                />
              </div>
            )}
            {/* ── Patterned walls (#2966) — pick which outer walls carry the
                pattern, same spatial selector the cutout/handle sections use.
                Suppressed when the pattern renders nothing on this bin, so the
                chips can't claim walls that export solid. */}
            {state.patternInertReason ? (
              <p className="mt-3 text-label leading-relaxed text-content-tertiary">
                {state.patternInertReason}
              </p>
            ) : (
              <div className="mt-3">
                <FieldLabel>{t('binDesigner.walls.pattern.sides')}</FieldLabel>
                <SideSelector
                  sides={patternSideStates}
                  onToggle={handlers.togglePatternSide}
                  ariaLabel={t('binDesigner.walls.pattern.sides')}
                />
                {state.patternSidesNote && (
                  <p className="mt-1 text-label leading-relaxed text-content-tertiary">
                    {state.patternSidesNote}
                  </p>
                )}
                {state.patternCollarNote !== undefined && (
                  <div className="mt-1">
                    <DependencyHint
                      reason={state.patternCollarNote}
                      actionLabel={t('binDesigner.dependency.editHeight')}
                      onAction={() => jumpToDesignerControl('bd-dimensions')}
                    />
                  </div>
                )}
              </div>
            )}
            {/* ── Divider walls (#2811) — the same pattern and scale carried
                through the compartment dividers, so a patterned bin doesn't
                read as hollow walls around solid dividers. */}
            <div className="mt-3 border-t border-stroke-subtle/50 pt-2">
              <FeatureToggle
                label={t('binDesigner.walls.pattern.dividers')}
                checked={state.dividersEnabled}
                onChange={() => handlers.handleDividersChange(!state.dividersEnabled)}
                disabledReason={state.dividersAvailableReason}
                info={t('binDesigner.walls.pattern.dividersHint')}
              />
              {state.dividersNote !== undefined && <Hint>{state.dividersNote}</Hint>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
