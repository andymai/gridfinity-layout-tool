/**
 * "Extend into drawer margin" toggle for a placed bin + optional wall
 * taper.
 *
 * When a baseplate adds drawer-fit padding, a bin against a padded edge can
 * extend its walls into that margin. The per-bin flag is stored on the Bin; the
 * actual overhang is derived live from the current padding at render/export
 * (see `@/shared/utils/drawerMargin`). The control appears only when the bin
 * abuts a padded edge. A bin with no design extends too, and a design made for
 * it starts with the overhang. It is disabled for an imported mesh or an
 * assembly, which print as stored.
 *
 * The taper angles the wall outward from the padding-wide base up to the rim so
 * the bin reaches into a drawer's curved sides; the per-side reach is derived
 * from the padding, so only the profile, band height and flare (or a draft's
 * lean) are stored on the Bin. It composes with an over-tiled baseplate: those
 * overhang feet are framed from the base, which the flare only widens above. On
 * a drawer edge with no padding, only the taper control shows, and it turns the
 * margin flag on and off with it.
 */

import { SegmentedControl, SliderInput } from '@/design-system';
import { FeatureToggle } from '@/shared/components/FeatureToggle';
import type { SegmentedControlOption } from '@/design-system';
import { useMutations } from '@/shared/contexts/MutationsContext';
import { useLinkedDesignKinds } from '@/shared/hooks/useLinkedDesignKinds';
import { explicitBinOverhang, designKindExtendsToMargin } from '@/shared/utils/drawerMargin';
import type { OverhangLayout } from '@/shared/utils/drawerMargin';
import {
  MAX_FLARE_MM,
  TAPER_STEP_MM,
  canTaper,
  marginControls,
  mergeTaper,
  taperOn,
} from '@/shared/utils/marginEdit';
import type { MarginTaper } from '@/shared/utils/marginEdit';
import { DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import { useTranslation } from '@/i18n';
import { LabelInfo } from '@/shared/components/InfoDot';
import type { Bin } from '@/core/types';
import { isErr } from '@/core/result';
import type { Result, LayoutError } from '@/core/result';
import { showErrorToast } from '@/shared/hooks/useResultToast';

interface ExtendToMarginToggleProps {
  bin: Bin;
  layout: OverhangLayout;
  variant?: 'desktop' | 'mobile';
}

export function ExtendToMarginToggle({
  bin,
  layout,
  variant = 'desktop',
}: ExtendToMarginToggleProps) {
  const t = useTranslation();
  const { updateBin } = useMutations();
  const designKinds = useLinkedDesignKinds();

  const linkedId = bin.linkedDesignId;
  const controls = marginControls(
    bin,
    layout,
    linkedId !== undefined && designKindExtendsToMargin(designKinds.get(linkedId))
  );
  if (controls === null) return null;
  const { padded, extendable, maxBand, leanLimit } = controls;
  // The export builds an expanded footprint in place of the margin, so only turning off makes sense.
  const expanded = explicitBinOverhang(bin) !== null;
  const showTaper = canTaper(controls, bin.extendToMargin) && (!expanded || taperOn(bin, controls));
  if (!padded && !showTaper) return null;
  const marginTaper = bin.marginTaper;
  const isTaperOn = marginTaper !== undefined && taperOn(bin, controls);
  const isDraft = marginTaper?.profile === 'draft';
  const lean = marginTaper?.angleDeg ?? 0;

  const profileOptions: SegmentedControlOption<MarginTaper['profile']>[] = [
    { value: 'chamfer', label: t('inspector.taper.chamfer') },
    { value: 'fillet', label: t('inspector.taper.fillet') },
    { value: 'draft', label: t('inspector.taper.draft') },
  ];

  const setTaper = (
    partial: Partial<MarginTaper>,
    extendToMargin?: boolean
  ): Result<void, LayoutError> =>
    updateBin(bin.id, {
      ...(extendToMargin === undefined ? {} : { extendToMargin }),
      marginTaper: mergeTaper(marginTaper, partial, controls),
    });

  // Without padding the margin flag does nothing alone, so the taper carries it.
  const toggleTaper = (): Result<void, LayoutError> =>
    setTaper({ enabled: !isTaperOn }, padded ? undefined : !isTaperOn);

  return (
    <div>
      {padded && (
        <>
          <FeatureToggle
            variant={variant}
            label={t('inspector.extendToMargin')}
            checked={extendable && bin.extendToMargin === true}
            disabled={!extendable || (expanded && bin.extendToMargin !== true)}
            onChange={() => {
              const updated = updateBin(bin.id, { extendToMargin: bin.extendToMargin !== true });
              if (isErr(updated)) showErrorToast(updated.error);
            }}
          />
          <p className="mt-1 px-2 text-micro leading-snug text-content-tertiary">
            {!extendable
              ? t('inspector.extendToMargin.fixedShape')
              : expanded
                ? t('inspector.extendToMargin.expanded')
                : t('inspector.extendToMargin.hint')}
          </p>
        </>
      )}

      {showTaper && (
        <div className={padded ? 'mt-2' : undefined}>
          <FeatureToggle
            variant={variant}
            label={t('inspector.taper')}
            checked={isTaperOn}
            onChange={toggleTaper}
          />
          {!padded && (
            <p className="mt-1 px-2 text-micro leading-snug text-content-tertiary">
              {t('inspector.taper.noPadding')}
            </p>
          )}
          {isTaperOn && (
            <div className="mt-1 flex flex-col gap-2 px-2">
              <SegmentedControl
                options={profileOptions}
                value={marginTaper.profile}
                onChange={(profile) => setTaper({ profile })}
                aria-label={t('inspector.taper.profile')}
                size="sm"
                fullWidth
              />
              {isDraft ? (
                <>
                  <SliderInput
                    label={t('inspector.taper.lean')}
                    value={lean}
                    onChange={(angleDeg) => setTaper({ angleDeg })}
                    min={DESIGNER_CONSTRAINTS.MIN_DRAFT_ANGLE}
                    max={DESIGNER_CONSTRAINTS.MAX_DRAFT_ANGLE}
                    step={DESIGNER_CONSTRAINTS.DRAFT_ANGLE_STEP}
                    unit="°"
                  />
                  {lean > leanLimit && (
                    <p className="text-micro leading-snug text-content-tertiary">
                      {t('binDesigner.overhang.taper.draftCapped', { angle: leanLimit })}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <SliderInput
                    label={t('inspector.taper.height')}
                    value={marginTaper.bandHeight}
                    onChange={(bandHeight) => setTaper({ bandHeight })}
                    min={0}
                    max={maxBand}
                    step={TAPER_STEP_MM}
                    unit="mm"
                  />
                  <SliderInput
                    label={t('inspector.taper.flare')}
                    value={marginTaper.flare ?? 0}
                    onChange={(flare) => setTaper({ flare })}
                    min={0}
                    max={MAX_FLARE_MM}
                    step={TAPER_STEP_MM}
                    unit="mm"
                    labelAddon={
                      <LabelInfo label={t('inspector.taper.flare')}>
                        {t('inspector.taper.flareDetail')}
                      </LabelInfo>
                    }
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
