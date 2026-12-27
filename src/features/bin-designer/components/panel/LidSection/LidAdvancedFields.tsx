import { MoreDisclosure } from '@/shared/components/MoreDisclosure';
import { SnappingSlider } from '../../controls/SnappingSlider';
import { StepperField } from '../shared/StepperField';
import { Hint, Readout } from '../shared';
import type { useTranslation } from '@/i18n';
import { FeatureToggle } from '../FeatureToggle';
import type { useLidSection } from './useLidSection';
import { MagnetFitFields } from '@/shared/components/MagnetFitFields';
import {
  LID_HINGE_FIT_MAX_MM,
  LID_HINGE_FIT_MIN_MM,
  LID_HINGE_FIT_STEP_MM,
  LID_MAGNET_HOLE_LIMITS,
  LID_SLIDE_CLEARANCE_MAX_MM,
  LID_SLIDE_CLEARANCE_MIN_MM,
  LID_SLIDE_CLEARANCE_STEP_MM,
} from '@/features/bin-designer/types';
import { useLidHinge } from '../HingeControls/useLidHinge';
import { useLidSlide } from '../SlideControls/useLidSlide';

type Translator = ReturnType<typeof useTranslation>;

function HingeFitField({ t }: { t: Translator }) {
  const { hinge, setFit } = useLidHinge();
  return (
    <div className="space-y-1">
      <StepperField
        label={t('binDesigner.lid.hinge.fitClearance')}
        unit="mm"
        value={hinge.fitClearanceMm}
        onChange={setFit}
        onStep={(delta) => setFit(hinge.fitClearanceMm + delta * LID_HINGE_FIT_STEP_MM)}
        min={LID_HINGE_FIT_MIN_MM}
        max={LID_HINGE_FIT_MAX_MM}
        step={LID_HINGE_FIT_STEP_MM}
        size="md"
        aria-label={t('binDesigner.lid.hinge.fitClearanceAria')}
        commitMode="deferred"
        info={t('binDesigner.lid.hinge.fitClearanceHint')}
      />
    </div>
  );
}

function SlideClearanceField({ t }: { t: Translator }) {
  const { slide, setClearance } = useLidSlide();
  return (
    <div className="space-y-1">
      <StepperField
        label={t('binDesigner.lid.slide.clearance')}
        unit="mm"
        value={slide.clearanceMm}
        onChange={setClearance}
        onStep={(delta) => setClearance(slide.clearanceMm + delta * LID_SLIDE_CLEARANCE_STEP_MM)}
        min={LID_SLIDE_CLEARANCE_MIN_MM}
        max={LID_SLIDE_CLEARANCE_MAX_MM}
        step={LID_SLIDE_CLEARANCE_STEP_MM}
        size="md"
        aria-label={t('binDesigner.lid.slide.clearanceAria')}
        commitMode="deferred"
        info={t('binDesigner.lid.slide.clearanceHint')}
      />
    </div>
  );
}

export function LidAdvancedFields({
  state,
  handlers,
  t,
}: {
  state: ReturnType<typeof useLidSection>['state'];
  handlers: ReturnType<typeof useLidSection>['handlers'];
  t: Translator;
}) {
  // Which mode-specific knobs the Advanced disclosure holds depends on the
  // current mode; the floor-plate thickness applies to every lid, so the
  // disclosure is always present now and never renders empty.
  const showMagnetAdvanced = state.attachment === 'magnetic';
  const showCoverageAdvanced = state.attachment === 'clickRails' && state.anyRail;
  // A sliding lid has no top surface to recess, no cavity to deepen and no seam
  // to relieve, so those three sections are hidden rather than shown inert. The
  // stored values survive — `resolveLidInputs` forces the geometry off without
  // touching the config — so switching attachment back restores them.
  const showTrayAdvanced = state.topSurface === 'tray' && !state.isSlide;

  // On a tray lid the geometry holds the floor at LID_TRAY_FLOOR even if the
  // design stored something thinner, so the field reads back from the resolver
  // rather than the raw param — otherwise it would sit directly above the
  // breakdown showing a number the part does not use. A hinged lid's floor is
  // the same story: a design that stored 0.8 is built at the floor.
  const shownThickness = state.trayBreakdown
    ? state.trayBreakdown.floorMm
    : Math.max(state.topThicknessMm, state.topThicknessMin);

  return (
    <MoreDisclosure label={t('binDesigner.lid.advanced')}>
      <div className="space-y-3 pt-2">
        <div className="space-y-1">
          <StepperField
            label={
              state.trayBreakdown
                ? t('binDesigner.lid.trayFloorThickness')
                : t('binDesigner.lid.topThickness')
            }
            unit="mm"
            value={shownThickness}
            onChange={handlers.setTopThickness}
            // Step from the SHOWN value, not the stored one. They differ
            // on a tray lid whose design stored less than the geometry
            // uses, and stepping from the stored value made the first
            // click compute a number that clamped straight back to what
            // was already displayed — a control that looked dead.
            onStep={(delta) =>
              handlers.setTopThickness(shownThickness + delta * state.topThicknessStep)
            }
            min={state.topThicknessMin}
            max={state.topThicknessMax}
            step={state.topThicknessStep}
            size="md"
            aria-label={
              state.trayBreakdown
                ? t('binDesigner.lid.trayFloorThicknessAria')
                : t('binDesigner.lid.topThicknessAria')
            }
            commitMode="deferred"
            info={
              state.trayBreakdown
                ? t('binDesigner.lid.trayFloorThicknessHint')
                : state.isHinge
                  ? t('binDesigner.lid.hingePlateFloorHint', {
                      min: state.topThicknessMin.toFixed(1),
                    })
                  : t('binDesigner.lid.topThicknessHint')
            }
          />
          {/* A tray splits the plate into recess + floor, and the field
              sets the floor — without the arithmetic spelled out, the
              overall thickness looks unrelated to what was typed (#3072). */}
          {state.trayBreakdown && (
            <dl className="text-content-tertiary space-y-0.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt>{t('binDesigner.lid.trayBreakdownRecess')}</dt>
                <dd className="tabular-nums">{state.trayBreakdown.recessMm.toFixed(1)} mm</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>{t('binDesigner.lid.trayBreakdownFloor')}</dt>
                <dd className="tabular-nums">{state.trayBreakdown.floorMm.toFixed(1)} mm</dd>
              </div>
              <div className="text-content-secondary flex justify-between gap-2 font-medium">
                <dt>{t('binDesigner.lid.trayBreakdownOverall')}</dt>
                <dd className="tabular-nums">{state.trayBreakdown.overallMm.toFixed(1)} mm</dd>
              </div>
            </dl>
          )}
          {!state.trayBreakdown &&
            !state.isHinge &&
            state.topThicknessEffective > state.topThicknessMm && (
              <Hint>
                {t('binDesigner.lid.topThicknessRaisedHint', {
                  thickness: state.topThicknessEffective.toFixed(1),
                })}
              </Hint>
            )}
        </div>

        {state.isHinge && <HingeFitField t={t} />}

        {state.showMateClearance && (
          <div className="space-y-1">
            <StepperField
              label={t('binDesigner.lid.mateClearance')}
              unit="mm"
              value={state.mateClearanceMm}
              syncKey={state.mateClearanceSyncKey}
              onChange={handlers.setMateClearance}
              onStep={(delta) =>
                handlers.setMateClearance(state.mateClearanceMm + delta * state.mateClearanceStep)
              }
              min={state.mateClearanceMin}
              max={state.mateClearanceMax}
              step={state.mateClearanceStep}
              inputDecimals={2}
              size="md"
              aria-label={t('binDesigner.lid.mateClearanceAria')}
              commitMode="deferred"
              info={t('binDesigner.lid.mateClearanceHint')}
            />
          </div>
        )}

        {state.isSlide && <SlideClearanceField t={t} />}

        {showMagnetAdvanced && (
          <div className="space-y-2">
            <MagnetFitFields
              label={t('binDesigner.lid.retentionMagnetDiameter')}
              hole={state.retentionMagnetDiameter}
              clearance={state.retentionMagnetClearance}
              limits={LID_MAGNET_HOLE_LIMITS}
              crushRibs={state.retentionMagnetCrushRibs}
              onChange={handlers.setRetentionMagnetHole}
            />
            <StepperField
              label={t('binDesigner.lid.retentionMagnetDepth')}
              unit="mm"
              value={state.retentionMagnetDepth}
              onChange={handlers.setRetentionMagnetDepth}
              onStep={(delta) =>
                handlers.setRetentionMagnetDepth(
                  state.retentionMagnetDepth + delta * state.retentionMagnetDepthStep
                )
              }
              min={state.retentionMagnetDepthMin}
              max={state.retentionMagnetDepthMax}
              step={state.retentionMagnetDepthStep}
              size="md"
              aria-label={t('binDesigner.lid.retentionMagnetDepthAria')}
              commitMode="deferred"
            />
            <div className="space-y-1">
              <StepperField
                label={t('binDesigner.lid.retentionEdgeMagnets')}
                value={state.retentionMagnetEdgeMagnets}
                onChange={handlers.setRetentionMagnetEdgeMagnets}
                onStep={(delta) =>
                  handlers.setRetentionMagnetEdgeMagnets(
                    state.retentionMagnetEdgeMagnets + delta * state.retentionMagnetEdgeStep
                  )
                }
                min={state.retentionMagnetEdgeMin}
                max={state.retentionMagnetEdgeMax}
                step={state.retentionMagnetEdgeStep}
                size="md"
                aria-label={t('binDesigner.lid.retentionEdgeMagnetsAria')}
                commitMode="deferred"
                info={t('binDesigner.lid.retentionEdgeMagnetsHint')}
              />
            </div>
          </div>
        )}

        {showCoverageAdvanced && (
          <div className="space-y-1">
            <SnappingSlider
              label={t('binDesigner.lid.clickRailCoverage')}
              value={state.clickRailCoverage}
              onChange={handlers.setClickRailCoverage}
              options={state.railCoverageOptions}
              unit="%"
            />
            <Readout>{state.railsReadout}</Readout>
          </div>
        )}

        <div className="space-y-1">
          <FeatureToggle
            label={t('binDesigner.lid.relieveInterior')}
            checked={state.relieveInterior}
            onChange={handlers.toggleRelieveInterior}
            disabledReason={state.relieveInteriorDisabledReason}
            info={
              state.relieveInterior
                ? t('binDesigner.lid.relieveInteriorHint')
                : t('binDesigner.lid.relieveInteriorOffHint')
            }
          />
        </div>

        {showTrayAdvanced && (
          <div className="space-y-2">
            <StepperField
              label={t('binDesigner.lid.trayDepth')}
              unit="mm"
              value={state.tray.depthMm}
              onChange={handlers.setTrayDepth}
              onStep={(delta) => handlers.setTrayDepth(state.tray.depthMm + delta * state.trayStep)}
              min={state.trayDepthMin}
              max={state.trayDepthMax}
              step={state.trayStep}
              size="md"
              aria-label={t('binDesigner.lid.trayDepthAria')}
              commitMode="deferred"
            />
            <StepperField
              label={t('binDesigner.lid.trayWall')}
              unit="mm"
              value={state.tray.wallMm}
              onChange={handlers.setTrayWall}
              onStep={(delta) => handlers.setTrayWall(state.tray.wallMm + delta * state.trayStep)}
              min={state.trayWallMin}
              max={state.trayWallMax}
              step={state.trayStep}
              size="md"
              aria-label={t('binDesigner.lid.trayWallAria')}
              commitMode="deferred"
            />
          </div>
        )}
      </div>
    </MoreDisclosure>
  );
}
