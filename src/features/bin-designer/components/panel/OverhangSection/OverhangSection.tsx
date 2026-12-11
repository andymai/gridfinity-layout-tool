/**
 * Overhang section: per-side outward body expansion (mm) + optional wall taper.
 *
 * Overhang grows the bin walls + stacking lip outward to fill the centering gap
 * a non-integral grid leaves in a drawer. Feet stay at the nominal footprint
 * (flat bottom under the overhang) unless the feet toggle is enabled. The taper
 * adds a flare *on top of* that overhang: the base keeps the overhang
 * width and the wall angles outward to the rim, so a bin can reach into the
 * curved upper part of a drawer wall its base can't sit in. Flare is
 * independent of overhang — a side with no overhang can still flare, since the
 * base only ever stays at or above nominal. Composes with feet, which are framed
 * from the base overhang and so need one to exist.
 * A feature toggle gates the per-side controls; values are retained while off.
 * Suppressed for custom-shape bins.
 *
 * The flare's per-side sliders repeat the same four side names as the overhang
 * block above them, so they sit under their own heading.
 */

import { useId } from 'react';
import { DESIGNER_CONSTRAINTS } from '../../../constants';
import { FeatureToggle } from '../FeatureToggle';
import { FeatureTip } from '../../FeatureTip';
import { OptionNotes, SubHeader } from '../shared';
import { OverhangSliderRow } from './OverhangSliderRow';
import { PlacementOverhangNotice } from './PlacementOverhangNotice';
import { TaperProfileCards } from './TaperProfileCards';
import { useOverhangSection, type OverhangSide } from './useOverhangSection';

export function OverhangSection() {
  const { state, handlers, meta, t } = useOverhangSection();
  const taperSidesHeadingId = useId();

  const sides: { side: OverhangSide; label: string }[] = [
    { side: 'left', label: t('binDesigner.overhang.side.left') },
    { side: 'right', label: t('binDesigner.overhang.side.right') },
    { side: 'front', label: t('binDesigner.overhang.side.front') },
    { side: 'back', label: t('binDesigner.overhang.side.back') },
  ];

  const { taper } = state;
  // Feet need base overhang to stand on, but stay togglable while already on —
  // otherwise dragging the base to 0 strands them checked and un-uncheckable.
  // Inert with detachable feet, and says so rather than looking live.
  const feetEnabled = (state.hasBaseOverhang || state.feet) && !state.feetSuperseded;
  const stacked = meta.stackedSliders;

  return (
    <div className="space-y-3">
      <SubHeader>{t('binDesigner.shape.section.footprint')}</SubHeader>
      <PlacementOverhangNotice />
      <FeatureToggle
        label={t('binDesigner.overhang.title')}
        checked={state.enabled}
        onChange={handlers.toggle}
        disabledReason={meta.disabledReason}
        badge={
          <FeatureTip
            tip="overhang"
            feature={t('binDesigner.overhang.title')}
            detail={
              <div className="space-y-2">
                <p>{t('binDesigner.overhang.hint')}</p>
                <OptionNotes
                  options={[
                    {
                      label: t('binDesigner.overhang.feet'),
                      note: t('binDesigner.overhang.feetHint'),
                    },
                  ]}
                />
              </div>
            }
          />
        }
        primaryControls={
          <>
            {sides.map(({ side, label }) => (
              // Wrapper relays hover + keyboard focus to the 3D wall highlight
              // without touching the shared slider primitives (onFocus/onBlur
              // bubble from the inner input).
              <div
                key={side}
                onMouseEnter={() => handlers.setHovered(side)}
                onMouseLeave={() => handlers.setHovered(null)}
                onFocus={() => handlers.setHovered(side)}
                onBlur={() => handlers.setHovered(null)}
              >
                <OverhangSliderRow
                  label={label}
                  value={state.base[side]}
                  onChange={(v) => handlers.setSide(side, v)}
                  min={DESIGNER_CONSTRAINTS.MIN_OVERHANG}
                  max={DESIGNER_CONSTRAINTS.MAX_OVERHANG}
                  step={DESIGNER_CONSTRAINTS.OVERHANG_STEP}
                  unit="mm"
                  stacked={stacked}
                />
              </div>
            ))}
            <div
              onMouseEnter={feetEnabled ? () => handlers.setHovered('feet') : undefined}
              onMouseLeave={feetEnabled ? () => handlers.setHovered(null) : undefined}
              onFocus={feetEnabled ? () => handlers.setHovered('feet') : undefined}
              onBlur={feetEnabled ? () => handlers.setHovered(null) : undefined}
            >
              <FeatureToggle
                label={t('binDesigner.overhang.feet')}
                checked={state.feet}
                onChange={handlers.toggleFeet}
                disabled={!feetEnabled}
                disabledReason={
                  state.feetSuperseded ? t('binDesigner.detachableFeet.supersedes') : undefined
                }
              />
            </div>

            <div className="mt-3 flex flex-col gap-2 border-t border-stroke-subtle pt-3">
              <FeatureToggle
                label={t('binDesigner.overhang.taper.title')}
                checked={taper.enabled}
                onChange={handlers.toggleTaper}
                badge={
                  <FeatureTip
                    tip="taperWalls"
                    feature={t('binDesigner.overhang.taper.title')}
                    detail={t('binDesigner.overhang.taper.hint')}
                  />
                }
                primaryControls={
                  <>
                    <TaperProfileCards
                      value={taper.profile}
                      onChange={handlers.setTaperProfile}
                      chamferLabel={t('binDesigner.overhang.taper.profileChamfer')}
                      filletLabel={t('binDesigner.overhang.taper.profileFillet')}
                      draftLabel={t('binDesigner.overhang.taper.profileDraft')}
                      groupLabel={t('binDesigner.overhang.taper.profile')}
                    />
                    {!taper.isDraft && (
                      <OverhangSliderRow
                        label={t('binDesigner.overhang.taper.bandHeight')}
                        value={taper.bandHeight}
                        onChange={handlers.setBandHeight}
                        min={DESIGNER_CONSTRAINTS.MIN_TAPER_BAND}
                        max={taper.maxBand}
                        step={DESIGNER_CONSTRAINTS.TAPER_BAND_STEP}
                        unit="mm"
                        stacked={stacked}
                      />
                    )}

                    {/* Labelled group: the four side names repeat the overhang
                    block above, so the heading has to be programmatically
                    attached, not just visually adjacent. */}
                    <div
                      role="group"
                      aria-labelledby={taperSidesHeadingId}
                      className="flex flex-col gap-2"
                    >
                      <p
                        id={taperSidesHeadingId}
                        className="mt-1 text-label font-medium text-content-tertiary"
                      >
                        {taper.isDraft
                          ? t('binDesigner.overhang.taper.draftSidesHeading')
                          : t('binDesigner.overhang.taper.sidesHeading')}
                      </p>
                      {sides.map(({ side, label }) => (
                        <div
                          key={side}
                          onMouseEnter={() => handlers.setHovered(side)}
                          onMouseLeave={() => handlers.setHovered(null)}
                          onFocus={() => handlers.setHovered(side)}
                          onBlur={() => handlers.setHovered(null)}
                        >
                          {taper.isDraft ? (
                            <OverhangSliderRow
                              label={label}
                              srLabel={t('binDesigner.overhang.taper.draftSideAria', {
                                side: label,
                              })}
                              value={taper.angles[side]}
                              onChange={(v) => handlers.setTaperSide(side, v)}
                              min={DESIGNER_CONSTRAINTS.MIN_DRAFT_ANGLE}
                              max={DESIGNER_CONSTRAINTS.MAX_DRAFT_ANGLE}
                              step={DESIGNER_CONSTRAINTS.DRAFT_ANGLE_STEP}
                              unit="°"
                              stacked={stacked}
                            />
                          ) : (
                            <OverhangSliderRow
                              label={label}
                              srLabel={t('binDesigner.overhang.taper.sideAria', { side: label })}
                              value={taper.sides[side]}
                              onChange={(v) => handlers.setTaperSide(side, v)}
                              min={DESIGNER_CONSTRAINTS.MIN_TAPER}
                              max={taper.maxPerSide}
                              step={DESIGNER_CONSTRAINTS.TAPER_STEP}
                              unit="mm"
                              stacked={stacked}
                            />
                          )}
                        </div>
                      ))}
                      {taper.cappedAngle !== null && (
                        <p className="text-label text-content-tertiary">
                          {t('binDesigner.overhang.taper.draftCapped', {
                            angle: taper.cappedAngle,
                          })}
                        </p>
                      )}
                    </div>
                  </>
                }
              />
            </div>
          </>
        }
      />
    </div>
  );
}
